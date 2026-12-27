package model

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestChannelSortByGroupKeepsPriorityInsideGroup(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:channel_sort_group?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&Channel{}))

	add := func(id int, group string, priority *int64) {
		require.NoError(t, db.Create(&Channel{Id: id, Name: group, Key: "k", Group: group, Priority: priority}).Error)
	}
	p := func(v int64) *int64 { return &v }
	add(1, "b", p(5))
	add(2, "a", p(1))
	add(3, "b", p(9))
	add(4, "a", nil)
	add(5, "a", p(1))
	add(6, "a", p(-3))

	ids := func(order string) []int {
		var out []int
		require.NoError(t, NewChannelSortOptions("group", order, false).Apply(db.Model(&Channel{})).Pluck("id", &out).Error)
		return out
	}
	require.Equal(t, []int{5, 2, 4, 6, 3, 1}, ids("asc"))
	require.Equal(t, []int{3, 1, 5, 2, 4, 6}, ids("desc"))
}
