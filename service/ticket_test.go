package service

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func encodeTestPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, color.NRGBA{R: uint8(x), G: uint8(y), B: 128, A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

// pngHeaderOnly 只有签名和 IHDR 的 PNG：DecodeConfig 能读出声明的尺寸，用来模拟解压炸弹。
func pngHeaderOnly(w, h uint32) []byte {
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 6 // 8 位 RGBA
	chunk := append([]byte("IHDR"), ihdr...)
	var buf bytes.Buffer
	buf.WriteString("\x89PNG\r\n\x1a\n")
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(ihdr)))
	buf.Write(chunk)
	_ = binary.Write(&buf, binary.BigEndian, crc32.ChecksumIEEE(chunk))
	return buf.Bytes()
}

func TestProcessTicketImage(t *testing.T) {
	out, err := processTicketImage(encodeTestPNG(t, 300, 200))
	require.NoError(t, err)
	assert.Equal(t, []byte{0xFF, 0xD8, 0xFF}, out.data[:3], "统一转成 JPEG")
	assert.Equal(t, 300, out.width)
	assert.Equal(t, 200, out.height)
	assert.Len(t, out.sum, 64)

	big, err := processTicketImage(encodeTestPNG(t, 3500, 2000))
	require.NoError(t, err)
	assert.LessOrEqual(t, big.width*big.height, ticketImageTargetPixels, "超过 600 万像素按面积缩小")
	assert.InDelta(t, 3500.0/2000.0, float64(big.width)/float64(big.height), 0.01, "保持比例")

	animatedWebP := append([]byte("RIFF\x00\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00"), 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0)
	cases := []struct {
		name string
		raw  []byte
		want error
	}{
		{"伪装成图片的文本", []byte("<?php echo 1; ?>"), errTicketImageType},
		{"GIF 不支持", []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"), errTicketImageType},
		{"动图 WebP", animatedWebP, errTicketImageType},
		{"声明 20000×20000 的解压炸弹", pngHeaderOnly(20000, 20000), errTicketImageDimensions},
		{"超过 3MB", make([]byte, TicketImageMaxBytes+1), errTicketImageTooLarge},
	}
	for _, tc := range cases {
		_, err := processTicketImage(tc.raw)
		assert.ErrorIs(t, err, tc.want, tc.name)
	}
}

func TestMaskTicketSecrets(t *testing.T) {
	key := "sk-" + "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefghijkl"
	cases := []struct {
		in, want string
		masked   bool
	}{
		{"我的 key 是 " + key + " 报错了", "我的 key 是 sk-AbCd****ijkl 报错了", true},
		{"sk-ant-api03-ZZZZZZZZZZZZZZZZZZZZ1234", "sk-ant-****1234", true},
		{"sk-short 不是完整的 key", "sk-short 不是完整的 key", false},
		{"没有 key", "没有 key", false},
	}
	for _, tc := range cases {
		got, masked := MaskTicketSecrets(tc.in)
		assert.Equal(t, tc.want, got)
		assert.Equal(t, tc.masked, masked, tc.in)
	}
}

func TestTicketAttachmentURLSignature(t *testing.T) {
	u, err := url.Parse(TicketAttachmentURL(42))
	require.NoError(t, err)
	assert.Equal(t, "/api/ticket/attachment/42", u.Path)
	exp, err := strconv.ParseInt(u.Query().Get("exp"), 10, 64)
	require.NoError(t, err)
	sig := u.Query().Get("sig")
	assert.Greater(t, exp, time.Now().Add(59*time.Minute).Unix())

	assert.True(t, VerifyTicketAttachmentURL(42, strconv.FormatInt(exp, 10), sig))
	assert.False(t, VerifyTicketAttachmentURL(43, strconv.FormatInt(exp, 10), sig), "换 id 不能复用签名")
	assert.False(t, VerifyTicketAttachmentURL(42, strconv.FormatInt(exp+600, 10), sig), "改过期时间签名失效")
	past := time.Now().Add(-time.Minute).Unix()
	assert.False(t, VerifyTicketAttachmentURL(42, strconv.FormatInt(past, 10), ticketAttachmentSignature(42, past)), "过期的地址不能用")
}
