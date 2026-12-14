package operation_setting

import (
	"encoding/json"
	"strings"

	"github.com/QuantumNous/new-api/setting/config"
)

// GroupHealthSetting configures scheduled active probing for /health channel monitoring.
type GroupHealthSetting struct {
	// ProbeEnabled toggles scheduled active probing for user-usable groups.
	ProbeEnabled bool `json:"probe_enabled"`
	// ProbeIntervalMinutes is how often the scheduler probes each group (5–1440 min).
	ProbeIntervalMinutes int `json:"probe_interval_minutes"`
	// ProbeModels is a JSON object mapping group name -> designated monitor model name,
	// e.g. {"default":"deepseek-v4.1-flash"}. Empty entries fall back to auto selection.
	ProbeModels string `json:"probe_models"`
}

var groupHealthSetting = GroupHealthSetting{
	ProbeEnabled:         true,
	ProbeIntervalMinutes: 30,
	ProbeModels:          `{"default":"deepseek-v4.1-flash"}`,
}

func init() {
	config.GlobalConfig.Register("group_health_setting", &groupHealthSetting)
}

func GetGroupHealthSetting() *GroupHealthSetting {
	return &groupHealthSetting
}

func GetGroupHealthProbeIntervalMinutes() int {
	v := groupHealthSetting.ProbeIntervalMinutes
	if v < 5 {
		return 30
	}
	if v > 1440 {
		return 1440
	}
	return v
}

func GetGroupHealthProbeModelMap() map[string]string {
	raw := strings.TrimSpace(groupHealthSetting.ProbeModels)
	if raw == "" {
		return map[string]string{}
	}
	var parsed map[string]string
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return map[string]string{}
	}
	cleaned := make(map[string]string, len(parsed))
	for k, v := range parsed {
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if k != "" && v != "" {
			cleaned[k] = v
		}
	}
	return cleaned
}
