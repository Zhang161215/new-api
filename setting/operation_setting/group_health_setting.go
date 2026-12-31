package operation_setting

import (
	"encoding/json"
	"strings"

	"github.com/QuantumNous/new-api/setting/config"
)

const (
	GroupHealthModeAuto         = "auto"
	GroupHealthModeChat         = "chat"
	GroupHealthModeConnectivity = "connectivity"
	GroupHealthModePassive      = "passive"
)

// GroupHealthGroupConfig stores optional per-group overrides for /health monitoring.
type GroupHealthGroupConfig struct {
	// Visible controls whether the group appears on the public /health board (nil => true).
	Visible *bool `json:"visible,omitempty"`
	// Mode controls probing strategy: auto | chat | connectivity | passive.
	Mode string `json:"mode,omitempty"`
	// IntervalMinutes overrides the global probe interval for this group (0 => inherit global, 5–1440).
	IntervalMinutes int `json:"interval_minutes,omitempty"`
	// ModelCheck 开启后，该分组主动拨测通过时顺带做降智检测（只对流式拨测的分组有效）。
	ModelCheck bool `json:"model_check,omitempty"`
	// ModelCheckPublic 控制降智检测结果是否展示在公开的渠道状态页。
	ModelCheckPublic bool `json:"model_check_public,omitempty"`
	// ModelPelican 让每次降智检测附带为该分组画一张「骑自行车的鹈鹕」，仅供人工对比。
	ModelPelican bool `json:"model_pelican,omitempty"`
}

// GroupHealthSetting configures scheduled active probing for /health channel monitoring.
type GroupHealthSetting struct {
	// ProbeEnabled toggles scheduled active probing for user-usable groups.
	ProbeEnabled bool `json:"probe_enabled"`
	// ProbeIntervalMinutes is how often the scheduler probes each group (5–1440 min).
	ProbeIntervalMinutes int `json:"probe_interval_minutes"`
	// ProbeModels is a JSON object mapping group name -> designated monitor model name,
	// e.g. {"default":"deepseek-v4.1-flash"}. Empty entries fall back to auto selection.
	ProbeModels string `json:"probe_models"`
	// GroupConfigs is a JSON object mapping group name -> GroupHealthGroupConfig
	// for per-group visibility, probe mode, and custom interval overrides.
	GroupConfigs string `json:"group_configs"`
	// ModelCheckIntervalHours 是同一渠道两次降智检测的最短间隔（1–168 小时）。
	ModelCheckIntervalHours int `json:"model_check_interval_hours"`
}

var groupHealthSetting = GroupHealthSetting{
	ProbeEnabled:         true,
	ProbeIntervalMinutes: 30,
	ProbeModels:          `{"default":"deepseek-v4.1-flash"}`,
	GroupConfigs:         `{}`,

	ModelCheckIntervalHours: 6,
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

func GetModelCheckIntervalHours() int {
	return min(max(groupHealthSetting.ModelCheckIntervalHours, 1), 168)
}

func NormalizeGroupHealthMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case GroupHealthModeChat:
		return GroupHealthModeChat
	case GroupHealthModeConnectivity:
		return GroupHealthModeConnectivity
	case GroupHealthModePassive:
		return GroupHealthModePassive
	default:
		return GroupHealthModeAuto
	}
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

func GetGroupHealthGroupConfigMap() map[string]GroupHealthGroupConfig {
	raw := strings.TrimSpace(groupHealthSetting.GroupConfigs)
	if raw == "" {
		return map[string]GroupHealthGroupConfig{}
	}
	var parsed map[string]GroupHealthGroupConfig
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return map[string]GroupHealthGroupConfig{}
	}
	cleaned := make(map[string]GroupHealthGroupConfig, len(parsed))
	for k, cfg := range parsed {
		k = strings.TrimSpace(k)
		if k == "" {
			continue
		}
		cfg.Mode = NormalizeGroupHealthMode(cfg.Mode)
		if cfg.IntervalMinutes < 0 {
			cfg.IntervalMinutes = 0
		} else if cfg.IntervalMinutes > 0 && cfg.IntervalMinutes < 5 {
			cfg.IntervalMinutes = 5
		} else if cfg.IntervalMinutes > 1440 {
			cfg.IntervalMinutes = 1440
		}
		cleaned[k] = cfg
	}
	return cleaned
}

func IsGroupHealthVisible(group string) bool {
	cfgs := GetGroupHealthGroupConfigMap()
	cfg, ok := cfgs[group]
	if !ok || cfg.Visible == nil {
		return true
	}
	return *cfg.Visible
}

func GetGroupHealthMode(group string) string {
	cfgs := GetGroupHealthGroupConfigMap()
	cfg, ok := cfgs[group]
	if !ok {
		return GroupHealthModeAuto
	}
	return NormalizeGroupHealthMode(cfg.Mode)
}

func GetGroupHealthEffectiveIntervalMinutes(group string) int {
	cfgs := GetGroupHealthGroupConfigMap()
	if cfg, ok := cfgs[group]; ok && cfg.IntervalMinutes >= 5 {
		if cfg.IntervalMinutes > 1440 {
			return 1440
		}
		return cfg.IntervalMinutes
	}
	return GetGroupHealthProbeIntervalMinutes()
}
