package constant

// AlphaSearchPath is the Codex standalone web search endpoint.
const AlphaSearchPath = "/v1/alpha/search"

// ChannelTypeServesAlphaSearch reports whether channels of this type can relay
// AlphaSearchPath. Advanced Custom and task plugin channels additionally need a
// route for the path, which their own filters check.
func ChannelTypeServesAlphaSearch(channelType int) bool {
	switch channelType {
	case ChannelTypeSub2API, ChannelTypeNewAPI, ChannelTypeCodex, ChannelTypeAdvancedCustom, ChannelTypeTaskPlugin:
		return true
	default:
		return false
	}
}
