package kr.or.kptu.work

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 요청 #4304: 파일 고르기 형식 판정. */
class FileChooserRulesTest {
    @Test fun emptyOrNullIsImage() {
        assertTrue(FileChooserRules.isImageRequest(null))
        assertTrue(FileChooserRules.isImageRequest(arrayOf()))
        assertTrue(FileChooserRules.isImageRequest(arrayOf("")))
    }

    @Test fun imageTypesAreImage() {
        assertTrue(FileChooserRules.isImageRequest(arrayOf("image/*")))
        assertTrue(FileChooserRules.isImageRequest(arrayOf("image/png", "image/jpeg")))
        assertTrue(FileChooserRules.isImageRequest(arrayOf("IMAGE/*, .HEIC")))
    }

    @Test fun nonImageStaysPlainChooser() {
        assertFalse(FileChooserRules.isImageRequest(arrayOf("application/pdf")))
        assertFalse(FileChooserRules.isImageRequest(arrayOf("image/*", "application/pdf")))
        assertFalse(FileChooserRules.isImageRequest(arrayOf(".hwp")))
    }

    @Test fun cameraFirstFollowsCapture() {
        assertTrue(FileChooserRules.cameraFirst(true))
        assertFalse(FileChooserRules.cameraFirst(false))
    }

    @Test fun captureName() {
        assertEquals("capture-5.jpg", FileChooserRules.captureFileName(5))
    }
}
