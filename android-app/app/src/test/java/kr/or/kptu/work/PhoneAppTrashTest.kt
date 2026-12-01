package kr.or.kptu.work

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** PHONE-폴더휴지통(0.5.35): 이 폰 폴더 [삭제] = 폴더째 앱 휴지통 · 복구 · 영구 삭제(휴지통 안만) · 30일 뒤 비움. */
class PhoneAppTrashTest {
    private val day = PhoneAppTrash.DAY_MS
    private val t0 = 1_764_000_000_000L

    private fun <T> withRoot(block: (File) -> T): T {
        val root = Files.createTempDirectory("apptrash").toFile().canonicalFile
        try {
            return block(root)
        } finally {
            root.deleteRecursively()
        }
    }

    private fun countingMover(): Pair<(File, File) -> Boolean, IntArray> {
        val n = IntArray(1)
        return Pair({ a: File, b: File -> n[0]++; a.renameTo(b) }, n)
    }

    @Test
    fun folderGoesWholeWithOneRename() = withRoot { root ->
        val dir = File(root, "Download/가짜 폴더").apply { mkdirs() }
        for (i in 0 until 600) File(dir, "f$i.txt").writeText("x")
        File(dir, "안/깊은").mkdirs(); File(dir, "안/깊은/a.jpg").writeText("1")
        val (mover, calls) = countingMover()
        val item = PhoneAppTrash.put(root, dir, t0, "0a1b2c3d", mover)
        assertEquals("파일 601개여도 이름 바꾸기 한 번", 1, calls[0])
        assertFalse(dir.exists())
        assertEquals("가짜 폴더", item.name); assertEquals("Download", item.from); assertEquals(601, item.count)
        val moved = File(PhoneAppTrash.home(root), "${item.id}/가짜 폴더")
        assertTrue(moved.isDirectory); assertTrue(File(moved, "안/깊은/a.jpg").exists())
        // 휴지통은 숨은 폴더 + .nomedia(갤러리·미디어 색인에서 빠짐), 다리 경로로는 닿지 않는다.
        assertTrue(File(PhoneAppTrash.home(root), ".nomedia").exists())
        assertTrue(PhoneAppTrash.DIR_NAME.startsWith("."))
        assertNull(PhoneFilesRules.segments(PhoneAppTrash.DIR_NAME))
        assertNull(PhoneFilesRules.resolve(root, "${PhoneAppTrash.DIR_NAME}/${item.id}"))
        // 목록: 원래 자리·개수·남은 날.
        val list = PhoneAppTrash.list(root)
        assertEquals(listOf(item), list)
        assertEquals(30, PhoneAppTrash.daysLeft(item.at, t0 + 1))
        assertEquals(29, PhoneAppTrash.daysLeft(item.at, t0 + day + 1))
        assertEquals(0, PhoneAppTrash.daysLeft(item.at, t0 + 30 * day))
        val msg = PhoneAppTrash.listMessage(list, t0 + 1)
        assertEquals("pfiles:trash:{\"days\":30,\"items\":[{\"id\":\"${item.id}\",\"n\":\"가짜 폴더\",\"from\":\"Download\",\"at\":$t0,\"c\":601,\"left\":30}]}", msg)
    }

    @Test
    fun putRefusesFilesTopFoldersAndRoot() = withRoot { root ->
        val f = File(root, "Download/a.txt").apply { parentFile.mkdirs(); writeText("1") }
        expect("not_dir") { PhoneAppTrash.put(root, f, t0, "00000001") }
        expect("keep") { PhoneAppTrash.put(root, File(root, "Download"), t0, "00000002") }
        expect("blocked") { PhoneAppTrash.put(root, root, t0, "00000003") }
        val outside = Files.createTempDirectory("out").toFile()
        try {
            expect("blocked") { PhoneAppTrash.put(root, outside, t0, "00000004") }
        } finally { outside.deleteRecursively() }
        // 옮기기가 실패하면 빈 칸을 남기지 않는다.
        val d = File(root, "Download/폴더").apply { mkdirs() }
        expect("write") { PhoneAppTrash.put(root, d, t0, "00000005") { _, _ -> false } }
        assertTrue(d.isDirectory)
        assertEquals(emptyList<PhoneAppTrash.Item>(), PhoneAppTrash.list(root))
    }

    @Test
    fun restoreGoesBackAndNumbersSameName() = withRoot { root ->
        val dir = File(root, "Documents/모음/보고").apply { mkdirs() }
        File(dir, "a.txt").writeText("1")
        val item = PhoneAppTrash.put(root, dir, t0, "11111111")
        val (mover, calls) = countingMover()
        assertEquals("Documents/모음/보고", PhoneAppTrash.restore(root, item.id, mover))
        assertEquals(1, calls[0])
        assertTrue(File(dir, "a.txt").exists())
        assertFalse("칸은 치운다", File(PhoneAppTrash.home(root), item.id).exists())
        // 같은 이름이 생겼으면 '이름 (2)'.
        val again = PhoneAppTrash.put(root, dir, t0 + 1, "22222222")
        File(root, "Documents/모음/보고").mkdirs()
        assertEquals("Documents/모음/보고 (2)", PhoneAppTrash.restore(root, again.id))
        assertTrue(File(root, "Documents/모음/보고 (2)/a.txt").exists())
        // 원래 부모가 없어졌으면 그 자리를 다시 만든다.
        val third = PhoneAppTrash.put(root, File(root, "Documents/모음/보고 (2)"), t0 + 2, "33333333")
        File(root, "Documents/모음").deleteRecursively()
        assertEquals("Documents/모음/보고 (2)", PhoneAppTrash.restore(root, third.id))
        // 기록(.where)이 깨져도 실제 칸을 기준으로 보이고 맨 위로 복구한다.
        val fourth = PhoneAppTrash.put(root, File(root, "Documents/모음/보고 (2)"), t0 + 3, "44444444")
        File(PhoneAppTrash.home(root), "${fourth.id}/${PhoneAppTrash.INFO}").writeText("{깨짐")
        val seen = PhoneAppTrash.list(root).single()
        assertEquals("보고 (2)", seen.name); assertEquals("", seen.from); assertEquals(1, seen.count); assertEquals(t0 + 3, seen.at)
        assertEquals("보고 (2)", PhoneAppTrash.restore(root, fourth.id))
        expect("not_found") { PhoneAppTrash.restore(root, fourth.id) }
    }

    @Test
    fun purgeOnlyInsideTrash() = withRoot { root ->
        val dir = File(root, "Download/지울").apply { mkdirs() }
        File(dir, "a.txt").writeText("1")
        val item = PhoneAppTrash.put(root, dir, t0, "55555555")
        // id 모양이 아니면(경로·../ 등) 받지 않는다.
        for (bad in listOf("../Download", "Download/지울", "${PhoneAppTrash.DIR_NAME}/${item.id}", "", "123-abc", item.id + "/..")) {
            assertFalse(bad, PhoneAppTrash.isId(bad))
            assertNull(bad, PhoneAppTrash.entryOf(root, bad))
        }
        // 다리 글도 경로·모양 틀린 id·확인 없음은 거절.
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"ids\":[\"../Download\"],\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"paths\":[\"Download/지울\"],\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"ids\":[\"${item.id}\"]}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"all\":true,\"ids\":[\"${item.id}\"],\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Purge(listOf(item.id), false), PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"ids\":[\"${item.id}\"],\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Purge(emptyList(), true), PhoneFilesRules.write("pfiles:op:{\"op\":\"purge\",\"all\":true,\"confirm\":true}"))
        // 휴지통 칸이 바로 가기(휴지통 밖을 가리킴)면 거절하고 밖 파일은 그대로.
        val keep = File(root, "Download/남길").apply { mkdirs() }
        File(keep, "b.txt").writeText("1")
        val fakeId = "1764000000001-66666666"
        Files.createSymbolicLink(File(PhoneAppTrash.home(root), fakeId).toPath(), keep.toPath())
        expect("not_found") { PhoneAppTrash.purge(root, fakeId) }
        assertTrue(File(keep, "b.txt").exists())
        // 칸 안의 바로 가기는 따라가지 않고 링크만 지운다.
        Files.createSymbolicLink(File(PhoneAppTrash.home(root), "${item.id}/지울/링크").toPath(), keep.toPath())
        val gone = PhoneAppTrash.purge(root, item.id)
        assertEquals(listOf(File(PhoneAppTrash.home(root), "${item.id}/지울/a.txt").path), gone)
        assertFalse(File(PhoneAppTrash.home(root), item.id).exists())
        assertTrue("휴지통 밖은 그대로", File(keep, "b.txt").exists())
    }

    @Test
    fun sweepEmptiesOnlyOlderThan30Days() = withRoot { root ->
        val old = PhoneAppTrash.put(root, File(root, "Download/옛").apply { mkdirs() }, t0, "77777777")
        val fresh = PhoneAppTrash.put(root, File(root, "Download/새").apply { mkdirs() }, t0 + 2 * day, "88888888")
        val now = t0 + 30 * day
        assertEquals(listOf(old.id), PhoneAppTrash.expired(PhoneAppTrash.list(root), now).map { it.id })
        PhoneAppTrash.sweep(root, now)
        assertEquals(listOf(fresh.id), PhoneAppTrash.list(root).map { it.id })
        assertEquals(2, PhoneAppTrash.daysLeft(fresh.at, now))
        assertFalse(File(PhoneAppTrash.home(root), old.id).exists())
    }

    @Test
    fun bridgeWords() {
        assertEquals(PhoneFilesRules.Write.AppTrash(listOf("Download/a")), PhoneFilesRules.write("pfiles:op:{\"op\":\"apptrash\",\"paths\":[\"Download/a\",\"Download/a\"],\"confirm\":true}"))
        assertNull("확인 없음", PhoneFilesRules.write("pfiles:op:{\"op\":\"apptrash\",\"paths\":[\"Download/a\"]}"))
        assertNull("맨 위 표준 폴더", PhoneFilesRules.write("pfiles:op:{\"op\":\"apptrash\",\"paths\":[\"DCIM\"],\"confirm\":true}"))
        assertNull("숨은 곳", PhoneFilesRules.write("pfiles:op:{\"op\":\"apptrash\",\"paths\":[\".WORK ON+ 휴지통\"],\"confirm\":true}"))
        assertNull("../", PhoneFilesRules.write("pfiles:op:{\"op\":\"apptrash\",\"paths\":[\"../x\"],\"confirm\":true}"))
        val id = "1764000000000-0a1b2c3d"
        assertEquals(PhoneFilesRules.Write.Restore(listOf(id)), PhoneFilesRules.write("pfiles:op:{\"op\":\"restore\",\"ids\":[\"$id\"],\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"restore\",\"ids\":[],\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Message.TrashList, PhoneFilesRules.message("pfiles:trash"))
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"apptrash\",\"count\":1,\"ids\":[\"$id\"]}", PhoneFilesRules.doneMessage(true, "apptrash", count = 1, ids = listOf(id)))
    }

    private fun expect(code: String, block: () -> Unit) {
        try {
            block()
            fail("expected $code")
        } catch (e: PhoneAppTrash.Failed) {
            assertEquals(code, e.code)
        }
    }
}
