package controller

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

// GetStatus 持有 OptionMapRWMutex 读锁时不能再次加读锁，否则遇到配置同步的写锁会死锁。
func TestGetStatusDoesNotDeadlockWithOptionWriter(t *testing.T) {
	gin.SetMode(gin.TestMode)
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		for {
			select {
			case <-stop:
				return
			default:
				common.OptionMapRWMutex.Lock()
				common.OptionMapRWMutex.Unlock() //nolint:staticcheck
			}
		}
	}()
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		for i := 0; i < 8; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for j := 0; j < 300; j++ {
					c, _ := gin.CreateTestContext(httptest.NewRecorder())
					c.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
					GetStatus(c)
				}
			}()
		}
		wg.Wait()
	}()
	select {
	case <-done:
		close(stop)
	case <-time.After(20 * time.Second):
		t.Fatal("GetStatus deadlocked with an option writer")
	}
}
