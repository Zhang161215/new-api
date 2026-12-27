package model

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGetChannelGroupNames(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Channel{}))
	rows := []*Channel{
		{Name: "group-names-1", Key: "k", Group: "gn-a, gn-b", Status: 1},
		{Name: "group-names-2", Key: "k", Group: "gn-b,gn-c", Status: 2},
	}
	for _, row := range rows {
		require.NoError(t, DB.Create(row).Error)
	}
	t.Cleanup(func() { DB.Where("name LIKE ?", "group-names-%").Delete(&Channel{}) })

	names, err := GetChannelGroupNames()
	require.NoError(t, err)
	require.True(t, names["gn-a"] && names["gn-b"] && names["gn-c"])
	require.False(t, names[""])
	require.False(t, names["gn-missing"])
}
