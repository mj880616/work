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

    @Test
    fun sliceStreamsOnlyTheAskedBytes() {
        val bytes = ByteArray(5000) { (it % 251).toByte() }
        val part = PhoneMediaRules.slice(ByteArrayInputStream(bytes), 1234, 100).readBytes()
        assertArrayEquals(bytes.copyOfRange(1234, 1334), part)
        // 파일보다 길게 물어도 있는 만큼만.
        assertArrayEquals(bytes.copyOfRange(4990, 5000), PhoneMediaRules.slice(ByteArrayInputStream(bytes), 4990, 100).readBytes())
        assertEquals(0, PhoneMediaRules.slice(ByteArrayInputStream(bytes), 0, 0).readBytes().size)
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
