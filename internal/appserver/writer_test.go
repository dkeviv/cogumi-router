package appserver

import (
	"context"
	"log/slog"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/alexei-led/codex-router/internal/config"
)

type fakeAPI struct {
	mu      sync.Mutex
	calls   []string
	written chan struct{}
}

func (f *fakeAPI) record(c string) {
	f.mu.Lock()
	f.calls = append(f.calls, c)
	f.mu.Unlock()
}

func (f *fakeAPI) Initialize(context.Context) error         { return nil }
func (f *fakeAPI) Provider(context.Context) (string, error) { return "router", nil }
func (f *fakeAPI) Resume(_ context.Context, thread string) (Resumed, error) {
	f.record("resume " + thread)
	return Resumed{}, nil
}

func (f *fakeAPI) UpdateSettings(_ context.Context, thread string, s Settings) error {
	f.record("update " + thread + " " + s.Model + "/" + string(s.Effort))
	f.written <- struct{}{}
	return nil
}
func (f *fakeAPI) Updates() <-chan SettingsUpdated { return nil }
func (f *fakeAPI) Close() error                    { return nil }

func TestSettingsWriterDedupesAndRewritesAfterManualPick(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
		manual := config.Route{Model: "gpt-6.2-sol", Effort: config.EffortHigh}
		api := &fakeAPI{written: make(chan struct{}, 8)}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), true)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		written := func() {
			t.Helper()
			select {
			case <-api.written:
			case <-time.After(waitFor):
				t.Fatal("no settings write")
			}
			synctest.Wait()
		}

		w.Enqueue("t", sol)
		written()
		w.Enqueue("t", sol)
		w.Enqueue("t", luna)
		written()
		w.Reported("t", manual)
		w.Enqueue("t", luna)
		written()
		cancel()
		<-done

		want := []string{"resume t", "update t gpt-6-sol/medium", "update t gpt-6-luna/low", "update t gpt-6-luna/low"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q", api.calls, want)
		}
	})
}

type gatedAPI struct {
	*fakeAPI
	started chan struct{}
	release chan struct{}
}

func (g *gatedAPI) UpdateSettings(ctx context.Context, thread string, s Settings) error {
	g.started <- struct{}{}
	<-g.release
	return g.fakeAPI.UpdateSettings(ctx, thread, s)
}

func TestSettingsWriterKeepsARouteQueuedDuringAWrite(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		native := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		routed := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
		api := &gatedAPI{fakeAPI: &fakeAPI{written: make(chan struct{}, 8)}, started: make(chan struct{}), release: make(chan struct{})}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), true)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		wait := func(c chan struct{}, what string) {
			t.Helper()
			select {
			case <-c:
			case <-time.After(waitFor):
				t.Fatal("no " + what)
			}
		}
		write := func() {
			t.Helper()
			wait(api.started, "settings write")
			api.release <- struct{}{}
			wait(api.written, "settings write done")
			synctest.Wait()
		}

		w.Enqueue("t", native)
		write()
		w.Enqueue("t", routed)
		wait(api.started, "settings write")
		w.Enqueue("t", native)
		api.release <- struct{}{}
		wait(api.written, "settings write done")
		synctest.Wait()
		write()
		cancel()
		<-done

		want := []string{"resume t", "update t gpt-6-sol/medium", "update t gpt-6-luna/low", "update t gpt-6-sol/medium"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q", api.calls, want)
		}
	})
}

func TestSettingsWriterResyncAndForget(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
		api := &fakeAPI{written: make(chan struct{}, 8)}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		w.Enqueue("gone", sol)
		w.Forget("gone")
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		written := func() {
			t.Helper()
			select {
			case <-api.written:
			case <-time.After(waitFor):
				t.Fatal("no settings write")
			}
			synctest.Wait()
		}

		w.Enqueue("t", sol)
		written()
		w.Resync("t", luna)
		written()
		w.Resync("t", sol)
		w.Forget("t")
		w.Resync("t", luna)
		w.Enqueue("u", luna)
		written()
		cancel()
		<-done

		want := []string{"update t gpt-6-sol/medium", "update t gpt-6-sol/medium", "update u gpt-6-luna/low"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q", api.calls, want)
		}
	})
}

func TestSettingsWriterDiscardDropsQueuedWriteAndWantedRoute(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
		high := config.Route{Model: "gpt-6-sol", Effort: config.EffortHigh}
		api := &gatedAPI{fakeAPI: &fakeAPI{written: make(chan struct{}, 8)}, started: make(chan struct{}), release: make(chan struct{})}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		wait := func(c chan struct{}, what string) {
			t.Helper()
			select {
			case <-c:
			case <-time.After(waitFor):
				t.Fatal("no " + what)
			}
		}

		w.Enqueue("t", sol)
		wait(api.started, "settings write")
		api.release <- struct{}{}
		wait(api.written, "settings write")
		synctest.Wait()
		w.Enqueue("t", luna)
		wait(api.started, "settings write")
		w.Enqueue("t", high)
		w.Discard("t")
		api.release <- struct{}{}
		wait(api.written, "settings write")
		synctest.Wait()
		w.Resync("t", sol)
		synctest.Wait()
		cancel()
		<-done

		want := []string{"update t gpt-6-sol/medium", "update t gpt-6-luna/low"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q (the discarded route must not be written or resynced)", api.calls, want)
		}
	})
}

func TestSettingsWriterDiscardWhileIdleForgetsWantedRoute(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
		api := &fakeAPI{written: make(chan struct{}, 8)}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		w.Enqueue("t", sol)
		w.Discard("t")
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		w.Resync("t", luna)
		synctest.Wait()
		cancel()
		<-done

		if len(api.calls) != 0 {
			t.Errorf("calls = %q, want none: Discard must forget the wanted route", api.calls)
		}
	})
}

type resumeGatedAPI struct {
	*fakeAPI
	resumeStarted chan struct{}
	resumeRelease chan struct{}
}

func (g *resumeGatedAPI) Resume(ctx context.Context, thread string) (Resumed, error) {
	g.resumeStarted <- struct{}{}
	<-g.resumeRelease
	return g.fakeAPI.Resume(ctx, thread)
}

func TestSettingsWriterDiscardBeforeAnInFlightWriteSends(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		api := &resumeGatedAPI{
			fakeAPI:       &fakeAPI{written: make(chan struct{}, 8)},
			resumeStarted: make(chan struct{}),
			resumeRelease: make(chan struct{}),
		}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), true)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		w.Enqueue("t", sol)
		select {
		case <-api.resumeStarted:
		case <-time.After(waitFor):
			t.Fatal("no resume")
		}
		w.Discard("t")
		api.resumeRelease <- struct{}{}
		synctest.Wait()
		cancel()
		<-done

		want := []string{"resume t"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q: Discard must cancel a write that has not been sent", api.calls, want)
		}
	})
}
