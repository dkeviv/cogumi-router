package appserver

import (
	"context"
	"log/slog"
	"runtime"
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
		discarded := make(chan []config.Route, 1)
		go func() { discarded <- w.Discard("t") }()
		for { // wait until Discard has stopped new writes, before the send finishes
			w.mu.Lock()
			stopped := w.generation["t"] > 0
			w.mu.Unlock()
			if stopped {
				break
			}
			runtime.Gosched()
		}
		api.release <- struct{}{}
		wait(api.written, "settings write")
		select {
		case got := <-discarded:
			if !slices.Equal(got, []config.Route{sol, luna}) {
				t.Errorf("Discard during a send = %+v, want [%+v %+v]", got, sol, luna)
			}
		case <-time.After(waitFor):
			t.Fatal("Discard did not return after the in-flight write finished")
		}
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

func TestSettingsWriterDiscardReportsSentRoutesOnly(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		api := &fakeAPI{written: make(chan struct{}, 8)}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		w.Enqueue("t", sol)
		select {
		case <-api.written:
		case <-time.After(waitFor):
			t.Fatal("no settings write")
		}
		synctest.Wait()

		if got := w.Discard("t"); !slices.Equal(got, []config.Route{sol}) {
			t.Errorf("Discard after a sent write = %+v, want [%+v]", got, sol)
		}
		if got := w.Discard("t"); len(got) != 0 {
			t.Errorf("second Discard = %+v, want none", got)
		}
		cancel()
		<-done

		w.Enqueue("u", sol)
		if got := w.Discard("u"); len(got) != 0 {
			t.Errorf("Discard of a queued, unsent route = %+v, want none", got)
		}
	})
}

func TestSettingsWriterDiscardWaitsForInFlightSend(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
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
		if got := w.Discard("t"); !slices.Equal(got, []config.Route{sol}) {
			t.Fatalf("Discard after the first write = %+v, want [%+v]", got, sol)
		}

		w.Enqueue("t", luna)
		wait(api.started, "settings write")
		result := make(chan []config.Route, 1)
		go func() { result <- w.Discard("t") }()
		api.release <- struct{}{}
		wait(api.written, "settings write")
		synctest.Wait()
		select {
		case got := <-result:
			if !slices.Equal(got, []config.Route{luna}) {
				t.Errorf("Discard during a send = %+v, want [%+v]", got, luna)
			}
		case <-time.After(waitFor):
			t.Fatal("Discard did not return after the in-flight write finished")
		}
		synctest.Wait()
		cancel()
		<-done
	})
}

func TestSettingsWriterRestoreWritesPastTheCurrentRoute(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
		api := &fakeAPI{written: make(chan struct{}, 8)}
		w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		w.Reported("t", sol)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		w.Restore("t", sol)
		select {
		case <-api.written:
		case <-time.After(waitFor):
			t.Fatal("no restore write")
		}
		synctest.Wait()
		cancel()
		<-done

		want := []string{"update t gpt-6-sol/medium"}
		if !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q: Restore must write even when current already matches", api.calls, want)
		}
	})
}

func TestSettingsWriterForgetInvalidatesAnInFlightSend(t *testing.T) {
	sol := config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium}
	luna := config.Route{Model: "gpt-6-luna", Effort: config.EffortLow}
	api := &gatedAPI{fakeAPI: &fakeAPI{written: make(chan struct{}, 8)}, started: make(chan struct{}), release: make(chan struct{})}
	w := NewSettingsWriter(slog.New(slog.DiscardHandler), false)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		w.Run(ctx, api)
		close(done)
	}()
	w.Enqueue("t", sol)
	select {
	case <-api.started:
	case <-time.After(waitFor):
		t.Fatal("no settings write")
	}

	forgotten := make(chan struct{})
	go func() {
		w.Forget("t")
		close(forgotten)
	}()
	select {
	case <-forgotten:
	case <-time.After(waitFor):
		t.Fatal("Forget blocked behind an in-flight settings send")
	}
	// A new route may be queued for this id while the old send is in flight.
	w.Enqueue("t", luna)
	api.release <- struct{}{}
	select {
	case <-api.written:
	case <-time.After(waitFor):
		t.Fatal("no settings write")
	}
	select {
	case <-api.started:
	case <-time.After(waitFor):
		t.Fatal("the fresh route was not sent after Forget")
	}
	w.mu.Lock()
	current, echoes := w.current["t"], slices.Clone(w.echoes["t"])
	w.mu.Unlock()
	if current != (config.Route{}) || len(echoes) != 0 {
		t.Fatalf("the forgotten in-flight send repopulated state: current=%+v echoes=%+v", current, echoes)
	}
	api.release <- struct{}{}
	select {
	case <-api.written:
	case <-time.After(waitFor):
		t.Fatal("no settings write")
	}
	cancel()
	<-done

	if want := []string{"update t gpt-6-sol/medium", "update t gpt-6-luna/low"}; !slices.Equal(api.calls, want) {
		t.Errorf("calls = %q, want %q", api.calls, want)
	}
}

func TestSettingsWriterForgetInvalidatesAQueuedWriteDuringResume(t *testing.T) {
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
		forgotten := make(chan struct{})
		go func() {
			w.Forget("t")
			close(forgotten)
		}()
		select {
		case <-forgotten:
		case <-time.After(waitFor):
			t.Fatal("Forget blocked behind an in-flight resume")
		}
		api.resumeRelease <- struct{}{}
		synctest.Wait()
		cancel()
		<-done

		if want := []string{"resume t"}; !slices.Equal(api.calls, want) {
			t.Errorf("calls = %q, want %q: Forget must invalidate the queued update", api.calls, want)
		}
	})
}
