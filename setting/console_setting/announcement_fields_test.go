package console_setting

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestValidateAnnouncementsPopupFields(t *testing.T) {
	wrap := func(extra string) string {
		return `[{"id":1,"content":"x","publishDate":"2026-12-27T00:00:00Z"` + extra + `}]`
	}
	for _, ok := range []string{``, `,"title":"新功能","menu":"invite","popup":true`, `,"title":"","popup":false`} {
		require.NoError(t, ValidateConsoleSettings(wrap(ok), "Announcements"), ok)
	}
	for _, bad := range []string{`,"menu":"/console/x"`, `,"menu":1`, `,"popup":"yes"`, `,"title":3`} {
		require.Error(t, ValidateConsoleSettings(wrap(bad), "Announcements"), bad)
	}
}
