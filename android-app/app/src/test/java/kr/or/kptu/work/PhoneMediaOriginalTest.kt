package kr.or.kptu.work

import kr.or.kptu.work.PhoneMediaRules.Media
import kr.or.kptu.work.PhoneMediaRules.Range
import kr.or.kptu.work.PhoneMediaRules.Request
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream

/** PHOTO-폰사진선명빨리(S73-139): 원본(media/<번호>)을 다시 압축 없이 흘려 보내는 답 — 머리글·범위 요청·경로 밖 거절. */
class PhoneMediaOriginalTest {
    private val key = "abcdefghijklmnopqrstuvwxyzABCDEF"
    private val base = "https://bokdoong.com/work/app/__phone/$key/"

    @Test
    fun wholeAnswerHasLengthTypeAndRanges() {
        val r = PhoneMediaRules.range(null, 4_200_000)
        assertEquals(Range.Whole, r)
        assertEquals(200, PhoneMediaRules.mediaStatus(r))
        val h = PhoneMediaRules.mediaHeaders(4_200_000, r)
        assertEquals("4200000", h["Content-Length"])
        assertEquals("bytes", h["Accept-Ranges"])
        assertEquals("nosniff", h["X-Content-Type-Options"])
        assertNull(h["Content-Range"])
        // 크기를 모르면 길이 없이 통째.
        assertNull(PhoneMediaRules.mediaHeaders(-1, Range.Whole)["Content-Length"])
        assertEquals(Range.Whole, PhoneMediaRules.range("bytes=0-99", -1))
    }

    @Test
    fun singleRangesAreServedAsPartial() {
        assertEquals(Range.Part(0, 99), PhoneMediaRules.range("bytes=0-99", 1000))
        assertEquals(Range.Part(500, 999), PhoneMediaRules.range("bytes=500-", 1000))
        assertEquals(Range.Part(900, 999), PhoneMediaRules.range("bytes=-100", 1000))
        assertEquals(Range.Part(0, 999), PhoneMediaRules.range("bytes=-5000", 1000))
        assertEquals(Range.Part(10, 999), PhoneMediaRules.range("bytes=10-99999", 1000))
        val p = PhoneMediaRules.range("Bytes=100-199", 1000)
        assertEquals(206, PhoneMediaRules.mediaStatus(p))
        val h = PhoneMediaRules.mediaHeaders(1000, p)
        assertEquals("100", h["Content-Length"])
        assertEquals("bytes 100-199/1000", h["Content-Range"])
        assertEquals("Partial Content", PhoneMediaRules.reasonOf(206))
    }

    @Test
    fun oddRangesFallBackOrAreRefused() {
        // 여러 구간·모양 틀림 → 통째(200)
        assertEquals(Range.Whole, PhoneMediaRules.range("bytes=0-1,5-6", 1000))
        assertEquals(Range.Whole, PhoneMediaRules.range("items=0-1", 1000))
        assertEquals(Range.Whole, PhoneMediaRules.range("bytes=-", 1000))
        assertEquals(Range.Whole, PhoneMediaRules.range("bytes=50-10", 1000))
        // 파일 밖 → 416
        val out = PhoneMediaRules.range("bytes=1000-", 1000)
        assertEquals(Range.Unsatisfiable, out)
        assertEquals(416, PhoneMediaRules.mediaStatus(out))
        assertEquals("bytes */1000", PhoneMediaRules.mediaHeaders(1000, out)["Content-Range"])
        assertEquals(Range.Unsatisfiable, PhoneMediaRules.range("bytes=-0", 1000))
    }

    /**
     * 요청 #4221: WebView가 가로챈 답의 흐름을 읽는 방식을 흉내 낸다(Chromium input_stream_reader.cc).
     * available()로 크기를 재 구간을 맞추고(밖이면 실패), 시작 위치만큼 skip()한 뒤 구간 길이만큼 읽는다.
     */
    private fun webViewRead(stream: java.io.InputStream, start: Long, end: Long?): ByteArray? {
        val size = stream.available().toLong()
        val last = if (size > 0) (end ?: (size - 1)).coerceAtMost(size - 1) else end ?: Long.MAX_VALUE
        if (size > 0 && start >= size) return null // ERR_REQUEST_RANGE_NOT_SATISFIABLE → 재생 실패
        var skip = start
        while (skip > 0) {
            val k = stream.skip(skip)
            if (k <= 0) return null
            skip -= k
        }
        val want = if (size > 0) (last - start + 1).toInt() else Int.MAX_VALUE
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (out.size() < want) {
            val n = stream.read(buf, 0, minOf(buf.size, want - out.size()))
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    @Test
    fun webViewGetsTheAskedBytesForEveryRange() {
        val bytes = ByteArray(5000) { (it % 251).toByte() }
        for ((h, want) in listOf("bytes=0-" to 0..4999, "bytes=1234-" to 1234..4999, "bytes=4990-" to 4990..4999,
            "bytes=100-199" to 100..199, "bytes=-100" to 4900..4999, "bytes=10-99999" to 10..4999)) {
            val r = PhoneMediaRules.range(h, bytes.size.toLong()) as Range.Part
            val got = webViewRead(PhoneMediaRules.forWebView(ByteArrayInputStream(bytes), r), r.start, r.end)
            assertArrayEquals(h, bytes.copyOfRange(want.first, want.last + 1), got)
            // 머리글 길이와 WebView가 읽은 길이가 같아야 한다(재생기는 길이가 다르면 멈춘다).
            assertEquals(h, PhoneMediaRules.mediaHeaders(bytes.size.toLong(), r)["Content-Length"], got!!.size.toString())
        }
        // 범위 없음(통째)은 흐름 그대로.
        assertArrayEquals(bytes, webViewRead(PhoneMediaRules.forWebView(ByteArrayInputStream(bytes), Range.Whole), 0, null))
    }

    @Test
    fun appMustNotSkipBeforeWebViewDoes() {
        // 예전 길(앱이 시작 위치까지 먼저 건너뜀)은 WebView가 한 번 더 건너뛰어 뒤쪽 구간(동영상 색인)을 못 읽었다.
        val bytes = ByteArray(5000) { (it % 251).toByte() }
        val pre = ByteArrayInputStream(bytes).also { it.skip(3000) }
        assertNull(webViewRead(pre, 3000, null))
        // 지금 길: 처음부터 주고 WebView가 건너뛴다.
        val r = PhoneMediaRules.range("bytes=3000-", 5000) as Range.Part
        assertArrayEquals(bytes.copyOfRange(3000, 5000), webViewRead(PhoneMediaRules.forWebView(ByteArrayInputStream(bytes), r), 3000, null))
    }

    @Test
    fun upToStopsAtTheLimit() {
        val bytes = ByteArray(5000) { (it % 251).toByte() }
        assertArrayEquals(bytes.copyOfRange(0, 200), PhoneMediaRules.upTo(ByteArrayInputStream(bytes), 200).readBytes())
        assertEquals(200, PhoneMediaRules.upTo(ByteArrayInputStream(bytes), 200).available())
        assertEquals(0, PhoneMediaRules.upTo(ByteArrayInputStream(bytes), 0).readBytes().size)
    }

    @Test
    fun rangeHeaderIsFoundWhateverTheCase() {
        assertEquals("bytes=0-1", PhoneMediaRules.rangeOf(mapOf("range" to "bytes=0-1")))
        assertEquals("bytes=2-3", PhoneMediaRules.rangeOf(mapOf("Accept" to "*/*", "Range" to "bytes=2-3")))
        assertNull(PhoneMediaRules.rangeOf(mapOf("Accept" to "*/*")))
        assertNull(PhoneMediaRules.rangeOf(null))
    }

    @Test
    fun contentTypeIsTheGalleryTypeOrOctetStream() {
        assertEquals("image/jpeg", PhoneMediaRules.safeMime("image/jpeg"))
        assertEquals("image/heic", PhoneMediaRules.safeMime("IMAGE/HEIC"))
        assertEquals("application/octet-stream", PhoneMediaRules.safeMime("text/html; x=<script>"))
        assertEquals("application/octet-stream", PhoneMediaRules.safeMime(null))
        val m = Media(7, "IMG_7.jpg", 3_000_000, 1_700_000_000_000, false, 1_700_000_000_000, "image/jpeg", 4000, 3000, 0, false, false)
        assertTrue(PhoneMediaRules.itemJson(m).contains("\"mime\":\"image/jpeg\""))
    }

    @Test
    fun originalIsOnlyByGalleryNumberNeverByPath() {
        assertEquals(Request.Original(7), PhoneMediaRules.request(base + "media/7", "GET", key))
        // 경로·이름·상위 폴더·추가 값은 받지 않는다(다른 파일 읽기 없음).
        for (bad in listOf("media/../files/raw", "media/7/../../x", "media/%2e%2e/7", "media/abc", "media/7?path=/sdcard/x", "media/", "media/7/x")) {
            val r = PhoneMediaRules.request(base + bad, "GET", key)
            assertTrue("$bad → $r", r == Request.Bad || r == null)
            assertFalse(r is Request.Original)
        }
        // 열쇠가 틀리면 원본도 없다. 다른 호스트·POST도.
        assertEquals(Request.WrongKey, PhoneMediaRules.request("https://bokdoong.com/work/app/__phone/ZZZZefghijklmnopqrstuvwxyzABCDEF/media/7", "GET", key))
        assertEquals(Request.Bad, PhoneMediaRules.request("https://evil.example/work/app/__phone/$key/media/7", "GET", key))
        assertEquals(Request.Bad, PhoneMediaRules.request(base + "media/7", "POST", key))
    }
}
