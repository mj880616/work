package kr.or.kptu.work

import kr.or.kptu.work.PhotoPickRules.Message
import kr.or.kptu.work.PhotoPickRules.Pick
import kr.or.kptu.work.PhotoPickRules.Picked
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** PHOTOPICK(요청 #4379 ②): 사진 선택기 다리 말·주소 번호·사진첩 찾기·답 모양. */
class PhotoPickTest {
    private fun media(id: Long, name: String, size: Long, taken: Long, video: Boolean = false) =
        PhoneMediaRules.Media(id, name, size, taken, false, taken, if (video) "video/mp4" else "image/jpeg", 100, 80, 0, video, false, "DCIM/Camera/")

    @Test
    fun messages() {
        assertEquals(Message.Start(Pick(5, false)), PhotoPickRules.message("photos:pick:{\"max\":5}"))
        assertEquals(Message.Start(Pick(PhotoPickRules.PICK_MAX, true)), PhotoPickRules.message("photos:pick:{\"video\":true}"))
        assertEquals(Message.Start(Pick(PhotoPickRules.PICK_MAX, false)), PhotoPickRules.message("photos:pick:{}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:{\"max\":0}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:{\"max\":31}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:{\"max\":2.5}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:{\"max\":\"3\"}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:{\"video\":1}"))
        assertEquals(Message.Bad, PhotoPickRules.message("photos:pick:nope"))
        assertNull(PhotoPickRules.message("photos:picks:{}"))
        assertNull(PhotoPickRules.message("photos:hello"))
        assertNull(PhotoPickRules.message(null))
        // 사진 메뉴 다리 말과 겹치지 않는다.
        assertNull(PhoneMediaRules.message("photos:pick:{}"))
        assertNull(PhotoEditRules.message("photos:pick:{}"))
    }

    @Test
    fun candidateIds() {
        assertEquals(1000000033L, PhotoPickRules.candidateId("content://media/picker/0/com.android.providers.media.photopicker/media/1000000033"))
        assertEquals(123L, PhotoPickRules.candidateId("content://media/picker_get_content/0/com.android.providers.media.photopicker/media/123"))
        assertEquals(77L, PhotoPickRules.candidateId("content://media/external/images/media/77"))
        assertEquals(78L, PhotoPickRules.candidateId("content://media/external/video/media/78"))
        assertEquals(9L, PhotoPickRules.candidateId("content://com.android.providers.media.documents/document/image%3A9"))
        assertEquals(10L, PhotoPickRules.candidateId("content://com.android.providers.media.documents/document/video%3A10"))
        assertNull(PhotoPickRules.candidateId("content://com.android.providers.media.documents/document/audio%3A9"))
        assertNull(PhotoPickRules.candidateId("content://media/picker/0/com.google.android.apps.photos.cloudpicker/media/abc"))
        assertNull(PhotoPickRules.candidateId("content://other.app/media/12"))
        assertNull(PhotoPickRules.candidateId("file:///sdcard/DCIM/a.jpg"))
        assertNull(PhotoPickRules.candidateId("content://media/external/images/media/1234567890123456789"))
    }

    @Test
    fun matchByIdThenNameSizeTime() {
        val list = listOf(media(5, "IMG_5.jpg", 500, 1_700_000_000_000), media(6, "IMG_6.jpg", 600, 1_700_000_100_000), media(7, "IMG_5.jpg", 500, 1_600_000_000_000))
        // 번호 + 이름이 맞으면 그 사진
        assertEquals(5L, PhotoPickRules.match(list, Picked("content://media/picker/0/x/media/5", "IMG_5.jpg", 500, 0))?.id)
        // 번호만 알고 이름·크기를 못 읽었으면 번호로
        assertEquals(6L, PhotoPickRules.match(list, Picked("content://media/picker/0/x/media/6", "", -1, 0))?.id)
        // 번호가 다른 사진을 가리키면(이름·크기 모두 다름) 번호를 믿지 않고 이름·크기로 찾는다 — 같은 이름·크기가 둘이면 찍은 시각이 가까운 것
        assertEquals(7L, PhotoPickRules.match(list, Picked("content://media/picker/0/x/media/6", "IMG_5.jpg", 500, 1_600_000_000_500))?.id)
        // 번호 없음: 이름 + 찍은 시각
        assertEquals(6L, PhotoPickRules.match(list, Picked("content://cloud/x", "img_6.JPG", -1, 1_700_000_101_000))?.id)
        // 크기 + 찍은 시각
        assertEquals(6L, PhotoPickRules.match(list, Picked("content://cloud/x", "other.jpg", 600, 1_700_000_100_000))?.id)
        // 아무것도 맞지 않으면 null(사진첩에 없음 — 바이트를 보내지 않고 missing으로만 센다)
        assertNull(PhotoPickRules.match(list, Picked("content://cloud/x", "nope.jpg", 1, 1)))
        assertNull(PhotoPickRules.match(list, Picked("content://media/picker/0/x/media/99", "IMG_99.jpg", 9, 0)))
    }

    @Test
    fun answerShape() {
        val list = listOf(media(5, "IMG_5.jpg", 500, 1_700_000_000_000), media(8, "V.mp4", 800, 1_700_000_000_000, video = true))
        val picked = listOf(
            Picked("content://media/picker/0/x/media/5", "IMG_5.jpg", 500, 0),
            Picked("content://media/picker/0/x/media/5", "IMG_5.jpg", 500, 0), // 같은 사진 두 번 → 한 번
            Picked("content://media/picker/0/x/media/8", "V.mp4", 800, 0),
            Picked("content://cloud/x", "gone.jpg", 3, 0),
        )
        val text = PhotoPickRules.answer(list, picked, 30)
        assertTrue(text.startsWith("photos:picked:{\"ok\":true,\"items\":[{\"id\":\"5\",\"name\":\"IMG_5.jpg\""))
        assertTrue(text.contains("{\"id\":\"8\",\"name\":\"V.mp4\""))
        assertTrue(text.contains("\"kind\":\"video\""))
        assertTrue(text.endsWith("],\"missing\":1,\"error\":\"\"}"))
        assertFalse(text.contains("content://"))
        assertFalse(text.contains("gone.jpg"))
        // max로 자른다
        val one = PhotoPickRules.answer(list, picked, 1)
        assertTrue(one.contains("\"id\":\"5\""))
        assertFalse(one.contains("\"id\":\"8\""))
        // 그만둠
        assertEquals("photos:picked:{\"ok\":true,\"items\":[],\"missing\":0,\"cancel\":true,\"error\":\"\"}", PhotoPickRules.answer(list, emptyList(), 30))
        // 실패 답
        assertEquals("photos:picked:{\"ok\":false,\"items\":[],\"missing\":0,\"error\":\"busy\"}", PhotoPickRules.pickedMessage(false, error = "busy"))
        assertEquals("photos:picked:{\"ok\":false,\"items\":[],\"missing\":0,\"error\":\"none\"}", PhotoPickRules.pickedMessage(false, error = "no\"ne"))
    }
}
