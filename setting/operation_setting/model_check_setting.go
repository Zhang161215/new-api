package operation_setting

import "github.com/QuantumNous/new-api/setting/config"

// ModelCheckSetting 降智检测：核对渠道实际返回的模型和思考能力。
type ModelCheckSetting struct {
	Enabled          bool `json:"enabled"`
	IntervalHours    int  `json:"interval_hours"`
	ModelsPerChannel int  `json:"models_per_channel"`
	// ThinkingEnabled 只对 GPT 模型生效，另外发送有标准答案的推理题。
	ThinkingEnabled bool `json:"thinking_enabled"`
}

var modelCheckSetting = ModelCheckSetting{
	Enabled:          false,
	IntervalHours:    6,
	ModelsPerChannel: 2,
	ThinkingEnabled:  true,
}

func init() {
	config.GlobalConfig.Register("model_check_setting", &modelCheckSetting)
}

// GetModelCheckSetting 返回限制在允许范围内的配置副本。
func GetModelCheckSetting() ModelCheckSetting {
	s := modelCheckSetting
	s.IntervalHours = min(max(s.IntervalHours, 1), 168)
	s.ModelsPerChannel = min(max(s.ModelsPerChannel, 1), 5)
	return s
}
