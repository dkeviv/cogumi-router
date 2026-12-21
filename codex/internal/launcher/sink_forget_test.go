package launcher

import (
	"context"
	"log/slog"
	"sync"
	"testing"
	"testing/synctest"

	"github.com/alexei-led/codex-router/internal/appserver"
	"github.com/alexei-led/codex-router/internal/config"
	"github.com/alexei-led/codex-router/internal/route"
)

type forgetAPI struct {
	mu    sync.Mutex
	calls int
}

func (a *forgetAPI) Initialize(context.Context) error         { return nil }
func (a *forgetAPI) Provider(context.Context) (string, error) { return "router", nil }
func (a *forgetAPI) Resume(context.Context, string) (appserver.Resumed, error) {
	return appserver.Resumed{}, nil
}
func (a *forgetAPI) UpdateSettings(context.Context, string, appserver.Settings) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.calls++
	return nil
}
func (a *forgetAPI) Updates() <-chan appserver.SettingsUpdated { return nil }
func (a *forgetAPI) Close() error                              { return nil }

var _ route.SettingsForgetter = (*sink)(nil)

func TestLauncherSinkForgetWritesClearsQueuedState(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		api := &forgetAPI{}
		w := appserver.NewSettingsWriter(slog.New(slog.DiscardHandler), false)
		s := &sink{writer: w}
		s.OnDecision(route.Decision{
			ThreadID: "thread",
			Route:    config.Route{Model: "gpt-6-sol", Effort: config.EffortMedium},
		})
		s.ForgetWrites("thread")

		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			w.Run(ctx, api)
			close(done)
		}()
		synctest.Wait()
		cancel()
		<-done

		api.mu.Lock()
		defer api.mu.Unlock()
		if api.calls != 0 {
			t.Fatalf("writes after ForgetWrites = %d, want 0", api.calls)
		}
	})
}
