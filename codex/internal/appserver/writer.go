package appserver

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/alexei-led/codex-router/internal/config"
)

const rpcTimeout = 5 * time.Second

// SettingsWriter mirrors routes into the Codex footer. Per thread it keeps
// only the newest wanted route (the engine accepts an echo of any later
// write as covering earlier ones), and at write time skips a route equal to
// the thread's current one: the last route written or reported by the
// app-server. Counting reports matters: after a manual /model pick and a
// resume, writing the router's old route again must not be skipped.
type SettingsWriter struct {
	log    *slog.Logger
	wake   chan struct{}
	resume bool

	mu      sync.Mutex
	queue   map[string]config.Route
	order   []string
	current map[string]config.Route
	wanted  map[string]config.Route // the last route enqueued, for Resync
	resumed map[string]bool
	// generation changes on Discard. A write popped before the discard
	// checks it before sending and will not write the dropped route.
	generation map[string]uint64
	// capture marks a Discard that still needs the route of a send that was
	// already in flight for its echo report. Forget clears it: a forgotten
	// send must not repopulate state.
	capture map[string]bool
	// echoes are the routes sent since the last Discard; they may still
	// produce a settings echo after a manual pick.
	echoes map[string][]config.Route
	// gates serialize a thread's send with Discard, so a discard cannot slip
	// between a write's generation check and its UpdateSettings call.
	gates map[string]*sync.Mutex
}

// NewSettingsWriter returns a writer. With resume it resumes each thread
// once, before its first write, so this client gets the thread's
// notifications; a caller that subscribes threads itself passes false.
func NewSettingsWriter(log *slog.Logger, resume bool) *SettingsWriter {
	return &SettingsWriter{
		log:        log,
		wake:       make(chan struct{}, 1),
		resume:     resume,
		queue:      map[string]config.Route{},
		current:    map[string]config.Route{},
		wanted:     map[string]config.Route{},
		resumed:    map[string]bool{},
		generation: map[string]uint64{},
		capture:    map[string]bool{},
		echoes:     map[string][]config.Route{},
		gates:      map[string]*sync.Mutex{},
	}
}

// Enqueue asks for r in thread's footer. It never blocks.
func (w *SettingsWriter) Enqueue(thread string, r config.Route) {
	w.mu.Lock()
	w.wanted[thread] = r
	w.push(thread, r)
	w.mu.Unlock()
	w.wakeUp()
}

// Restore writes r again for thread after a discarded write may have landed
// on a manual pick. It does not trust current: the app-server's footer may
// already have been changed to the stale route.
func (w *SettingsWriter) Restore(thread string, r config.Route) {
	w.mu.Lock()
	w.wanted[thread] = r
	w.current[thread] = config.Route{}
	w.push(thread, r)
	w.mu.Unlock()
	w.wakeUp()
}

func (w *SettingsWriter) wakeUp() {
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

// push queues r under w.mu. Always queue: current is stale while a write for
// the thread is in flight, so next() dedupes once that write has finished.
func (w *SettingsWriter) push(thread string, r config.Route) {
	if _, queued := w.queue[thread]; !queued {
		w.order = append(w.order, thread)
	}
	w.queue[thread] = r
}

// Reported records a thread/settings/updated value.
func (w *SettingsWriter) Reported(thread string, r config.Route) {
	w.mu.Lock()
	w.current[thread] = r
	w.mu.Unlock()
}

// Resync takes the route an app-server reports for thread after a
// (re)subscribe and queues the last wanted route again, so a restarted
// app-server's footer catches up. Nothing is written when they match.
func (w *SettingsWriter) Resync(thread string, current config.Route) {
	w.mu.Lock()
	w.current[thread] = current
	r, ok := w.wanted[thread]
	if ok {
		w.push(thread, r)
	}
	w.mu.Unlock()
	if ok {
		select {
		case w.wake <- struct{}{}:
		default:
		}
	}
}

// Discard drops a thread's queued route and its wanted route, so neither the
// queue nor a later Resync writes it. A write not yet sent is aborted; one
// already in flight is waited for and included in the returned routes, which
// may still echo after a manual pick.
func (w *SettingsWriter) Discard(thread string) []config.Route {
	// Stop new writes first: bump the generation and drop what is queued, so
	// a send finishing now cannot be followed by another.
	w.mu.Lock()
	w.generation[thread]++
	delete(w.queue, thread)
	w.order = slices.DeleteFunc(w.order, func(t string) bool { return t == thread })
	delete(w.wanted, thread)
	w.capture[thread] = true
	w.mu.Unlock()

	// A send already past the generation check is waited for; its route may
	// still echo after the pick.
	gate := w.gate(thread)
	gate.Lock()
	defer gate.Unlock()
	w.mu.Lock()
	defer w.mu.Unlock()
	echoes := slices.Clone(w.echoes[thread])
	delete(w.echoes, thread)
	delete(w.capture, thread)
	return echoes
}

// gate returns the mutex that serializes thread's sends with Discard.
func (w *SettingsWriter) gate(thread string) *sync.Mutex {
	w.mu.Lock()
	defer w.mu.Unlock()
	g := w.gates[thread]
	if g == nil {
		g = &sync.Mutex{}
		w.gates[thread] = g
	}
	return g
}

// Forget invalidates any popped write for thread and drops its route state.
// The generation stays as a tombstone: a job popped before Forget must not
// match a later missing entry at zero. It never waits for a send, so the
// engine may call it while holding its lock; a completing send checks the
// generation and capture flag before it may update current or echoes.
func (w *SettingsWriter) Forget(thread string) {
	w.mu.Lock()
	w.generation[thread]++
	delete(w.capture, thread)
	w.dropLocked(thread)
	w.mu.Unlock()
}

func (w *SettingsWriter) dropLocked(thread string) {
	delete(w.queue, thread)
	w.order = slices.DeleteFunc(w.order, func(t string) bool { return t == thread })
	delete(w.current, thread)
	delete(w.wanted, thread)
	delete(w.resumed, thread)
	delete(w.echoes, thread)
}

// next pops the oldest queued thread whose route still needs writing.
func (w *SettingsWriter) next() (thread string, r config.Route, resume bool, generation uint64, ok bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for len(w.order) > 0 {
		thread = w.order[0]
		w.order = slices.Delete(w.order, 0, 1)
		r = w.queue[thread]
		delete(w.queue, thread)
		if w.current[thread] != r {
			return thread, r, w.resume && !w.resumed[thread], w.generation[thread], true
		}
	}
	return "", config.Route{}, false, 0, false
}

// Run writes queued routes through api until ctx ends. A caller that
// reconnects runs it again with the new api; the queue carries over.
func (w *SettingsWriter) Run(ctx context.Context, api API) {
	for {
		for {
			thread, r, resume, generation, ok := w.next()
			if !ok {
				break
			}
			w.write(ctx, api, thread, r, resume, generation)
		}
		select {
		case <-ctx.Done():
			return
		case <-w.wake:
		}
	}
}

func (w *SettingsWriter) write(ctx context.Context, api API, thread string, r config.Route, resume bool, generation uint64) {
	ctx, cancel := context.WithTimeout(ctx, rpcTimeout)
	defer cancel()
	if resume {
		var rpcErr *RPCError
		switch _, err := api.Resume(ctx, thread); {
		case err == nil:
			w.markResumed(thread, generation)
		case errors.As(err, &rpcErr):
			w.markResumed(thread, generation)
			w.log.Info("appserver-resume-skipped", "thread", thread, "code", rpcErr.Code)
		default:
			w.log.Warn("appserver-resume-failed", "thread", thread, "err", err)
		}
	}
	gate := w.gate(thread)
	gate.Lock()
	defer gate.Unlock()
	if !w.sameGeneration(thread, generation) {
		return
	}
	if err := api.UpdateSettings(ctx, thread, Settings{Model: r.Model, Effort: r.Effort}); err != nil {
		w.log.Warn("appserver-settings-failed", "thread", thread, "err", err)
		return
	}
	w.mu.Lock()
	if w.generation[thread] == generation || w.capture[thread] {
		w.current[thread] = r
		w.echoes[thread] = append(w.echoes[thread], r)
	}
	w.mu.Unlock()
	w.log.Info("appserver-settings", "thread", thread, "model", r.Model, "effort", r.Effort)
}

func (w *SettingsWriter) sameGeneration(thread string, generation uint64) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.generation[thread] == generation
}

func (w *SettingsWriter) markResumed(thread string, generation uint64) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.generation[thread] == generation {
		w.resumed[thread] = true
	}
}
