package kr.or.kptu.work

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 요청 #4326: 줄 손잡이 시스템 제스처 제외 요청 읽기(density 2 = CSS px의 두 배). */
class GestureRulesTest {
    private fun parse(data: String?) = GestureRules.parse(data, 2f, 1080, 2000)

    @Test fun otherMessagesAreNotGesture() {
        assertNull(parse(null))
        assertNull(parse("pull:on"))
        assertNull(parse("bar:#fff"))
    }

    @Test fun clearAndEmptyReleaseEverything() {
        assertEquals(emptyList<GestureRules.Box>(), parse("gesture:clear"))
        assertEquals(emptyList<GestureRules.Box>(), parse("gesture:"))
        assertEquals(emptyList<GestureRules.Box>(), parse("gesture:abc;1,2"))
    }

    @Test fun cssPixelsBecomeViewPixels() {
        // 왼쪽 손잡이(4,100)–(40,144), 오른쪽 손잡이(500,100)–(536,144), 보이는 폭 540 CSS px = 1080px
        val r = parse("gesture:4,100,40,144;500,100,536,144")!!
        assertEquals(listOf(GestureRules.Box(8, 200, 80, 288), GestureRules.Box(1000, 200, 1072, 288)), r)
    }

    @Test fun middleOfScreenAndWideBoxesAreRefused() {
        assertTrue(parse("gesture:200,100,236,144")!!.isEmpty())   // 가장자리에 안 닿음
        assertTrue(parse("gesture:0,100,100,144")!!.isEmpty())      // 폭 64dp 넘음
        assertTrue(parse("gesture:4,100,4,144;4,144,40,100")!!.isEmpty()) // 빈 사각형·뒤집힌 사각형
    }

    @Test fun clampedInsideTheView() {
        val r = parse("gesture:-10,-20,30,50")!!
        assertEquals(listOf(GestureRules.Box(0, 0, 60, 100)), r)
    }

    @Test fun edgeHeightCappedAtSystemLimit() {
        // 200dp = CSS px 200. 44px짜리 6개 = 264 → 4개(176)까지, 다섯째는 넘어서 뺀다. 오른쪽 가장자리는 따로 센다.
        val left = (0 until 6).joinToString(";") { "4,${it * 50},40,${it * 50 + 44}" }
        val right = "500,0,536,44"
        val r = parse("gesture:$left;$right")!!
        assertEquals(4, r.count { it.right < 540 })
        assertEquals(1, r.count { it.left > 540 })
    }

    @Test fun rectCountCapped() {
        val many = (0 until 40).joinToString(";") { "4,${it},40,${it + 1}" }
        assertTrue(parse("gesture:$many")!!.size <= GestureRules.MAX_RECTS)
    }
}
