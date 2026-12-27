package model

import (
	"testing"

	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/stretchr/testify/assert"
)

func TestAlphaSearchOnlySelectsSupportingChannels(t *testing.T) {
	filters := []dto.ChannelFilter{{Kind: dto.FilterRequestPath, RequestPath: constant.AlphaSearchPath}}
	for channelType, want := range map[int]bool{
		constant.ChannelTypeOpenAI:         false,
		constant.ChannelTypeAnthropic:      false,
		constant.ChannelTypeCodex:          true,
		constant.ChannelTypeSub2API:        true,
		constant.ChannelTypeNewAPI:         true,
		constant.ChannelTypeAdvancedCustom: false, // no route configured
	} {
		got, _ := ChannelSatisfiesFilters(&Channel{Type: channelType}, "gpt-5.1", filters)
		assert.Equal(t, want, got, "channel type %d", channelType)
	}

	chat := []dto.ChannelFilter{{Kind: dto.FilterRequestPath, RequestPath: "/v1/chat/completions"}}
	got, _ := ChannelSatisfiesFilters(&Channel{Type: constant.ChannelTypeOpenAI}, "gpt-5.1", chat)
	assert.True(t, got)
}
