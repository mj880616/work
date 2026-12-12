package kr.or.kptu.work

import kr.or.kptu.work.PhoneFilesRules.Entry
import kr.or.kptu.work.PhoneFilesRules.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class PhoneFilesRulesTest {
    private val key = "abcdefghijklmnopqrstuvwxyzABCDEF"
    private val base = "https://bokdoong.com/work/app/__phone/$key/files/"

    // PF1: 폰 맨 위(뿌리)에 있는 파일·한글 이름·색인 줄 모양이 다른 파일도 색인 줄을 찾아야 휴지통으로 간다.
    private val sd = "/storage/emulated/0"
    private fun nfd(s: String) = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD)

    @Test
    fun indexKeyFindsTopLevelFile() {
        // 안드로이드 색인은 맨 위 파일의 relative_path를 "/"로 둔다(빈 글이 아님). 0.5.41까지는 ""로만 찾아 늘 missing이었다.
        val k = PhoneFilesRules.indexKey("보고서.hwp", "$sd/보고서.hwp")!!
        assertTrue(k.matches("/", "보고서.hwp", "$sd/보고서.hwp"))
        assertTrue(k.matches("/", "보고서.hwp", null))
        assertTrue(k.matches("", "보고서.hwp", null))
        assertFalse(k.matches("Download/", "보고서.hwp", "$sd/Download/보고서.hwp"))
    }

    @Test
    fun indexKeyFindsNestedFileOnlyInItsFolder() {
        val k = PhoneFilesRules.indexKey("Download/회의/a.pdf", "$sd/Download/회의/a.pdf")!!
        assertTrue(k.matches("Download/회의/", "a.pdf", null))
        assertFalse(k.matches("/", "a.pdf", "$sd/a.pdf"))
        assertFalse(k.matches("Download/", "a.pdf", "$sd/Download/a.pdf"))
        assertFalse(k.matches("Download/회의/", "b.pdf", null))
    }

    @Test
    fun indexKeyAcceptsOtherHangulNormalization() {
        // 같은 한글 이름이 색인에는 풀어 쓴 꼴(NFD)로 있을 수 있다(다른 기기·앱에서 옮겨 온 파일). 이름·폴더 모두.
        val k = PhoneFilesRules.indexKey("문서/보고서.hwp", "$sd/문서/보고서.hwp")!!
        assertTrue(k.matches(nfd("문서") + "/", nfd("보고서.hwp"), null))
        val top = PhoneFilesRules.indexKey(nfd("보고서.hwp"), "$sd/" + nfd("보고서.hwp"))!!
        assertTrue(top.matches("/", "보고서.hwp", null))
    }

    @Test
    fun indexKeyFallsBackToFullPath() {
        // relative_path가 비었거나(null) 기기마다 모양이 달라도, 전체 경로(_data)가 같으면 그 줄이다.
        val k = PhoneFilesRules.indexKey("보고서.hwp", "$sd/보고서.hwp")!!
        assertTrue(k.matches(null, "보고서.hwp", "$sd/보고서.hwp"))
        assertTrue(k.matches(null, null, "$sd/" + nfd("보고서.hwp")))
        assertFalse(k.matches(null, "보고서.hwp", "$sd/Download/보고서.hwp"))
    }

    @Test
    fun indexKeySelectionAndArgsAgree() {
        for (k in listOf(
            PhoneFilesRules.indexKey("보고서.hwp", "$sd/보고서.hwp")!!,
            PhoneFilesRules.indexKey("Download/a.pdf", "$sd/Download/a.pdf")!!,
        )) {
            assertEquals(k.selection().count { it == '?' }, k.args().size)
        }
        assertNull(PhoneFilesRules.indexKey("../x.hwp", "$sd/x.hwp"))
        assertNull(PhoneFilesRules.indexKey("Android/data/x/a.pdf", "$sd/Android/data/x/a.pdf"))
    }

    @Test
    fun indexRowMustBeTheSameFile() {
        // 고른 줄의 전체 경로가 있으면 그 파일 자리와 같아야 휴지통에 넣는다(같은 이름의 다른 폴더 파일을 넣지 않게).
        assertTrue(PhoneFilesRules.indexRowOk("$sd/보고서.hwp", "보고서.hwp", sd))
        assertTrue(PhoneFilesRules.indexRowOk("$sd/" + nfd("보고서.hwp"), "보고서.hwp", sd))
        assertTrue(PhoneFilesRules.indexRowOk(null, "보고서.hwp", sd))
        assertFalse(PhoneFilesRules.indexRowOk("$sd/Download/보고서.hwp", "보고서.hwp", sd))
        assertFalse(PhoneFilesRules.indexRowOk("$sd/x보고서.hwp", "보고서.hwp", sd))
        assertTrue(PhoneFilesRules.indexRowOk("$sd/Download/a.pdf", "Download/a.pdf", sd))
        // 뿌리의 다른 이름(같은 곳)은 받고, 다른 저장 공간(SD 카드 등)은 받지 않는다.
        assertTrue(PhoneFilesRules.indexRowOk("/sdcard/보고서.hwp", "보고서.hwp", sd))
        assertFalse(PhoneFilesRules.indexRowOk("/storage/1234-ABCD/보고서.hwp", "보고서.hwp", sd))
    }

    @Test
    fun onlyFilesAddressesAreTaken() {
        // 사진 다리 주소·다른 주소는 넘긴다(null → 다음 다리).
        assertNull(PhoneFilesRules.request("https://bokdoong.com/work/app/__phone/$key/page", "GET", key))
        assertNull(PhoneFilesRules.request("https://bokdoong.com/work/app/index.html", "GET", key))
        assertNull(PhoneFilesRules.request("https://bokdoong.com/work/app/__phone/$key/page?folder=files/x", "GET", key))
        assertEquals(Request.List(""), PhoneFilesRules.request(base + "list", "GET", key))
        assertEquals(Request.List("Documents/회의"), PhoneFilesRules.request(base + "list?dir=Documents%2F%ED%9A%8C%EC%9D%98", "GET", key))
        assertEquals(Request.Recent(200), PhoneFilesRules.request(base + "recent", "GET", key))
        assertEquals(Request.Recent(50), PhoneFilesRules.request(base + "recent?limit=50", "GET", key))
        assertEquals(Request.Raw("Download/a b.pdf"), PhoneFilesRules.request(base + "raw?path=Download%2Fa+b.pdf", "GET", key))
        assertEquals(Request.Thumb("DCIM/x.jpg", true), PhoneFilesRules.request(base + "thumb?path=DCIM%2Fx.jpg&s=large", "GET", key))
    }

    @Test
    fun sameDoorAsPhotoBridge() {
        val other = "ZZZZefghijklmnopqrstuvwxyzABCDEF"
        assertEquals(Request.WrongKey, PhoneFilesRules.request("https://bokdoong.com/work/app/__phone/$other/files/list", "GET", key))
        assertEquals(Request.WrongKey, PhoneFilesRules.request(base + "list", "GET", ""))
        assertEquals(Request.Bad, PhoneFilesRules.request("https://evil.example/work/app/__phone/$key/files/list", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request("http://bokdoong.com/work/app/__phone/$key/files/list", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request("https://bokdoong.com:8443/work/app/__phone/$key/files/list", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request("https://u@bokdoong.com/work/app/__phone/$key/files/list", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "list", "POST", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "list#x", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "write", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "list?dir=a&dir=b", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "list?path=a", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "recent?limit=0", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "recent?limit=999", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "raw", "GET", key))
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "thumb?path=a.jpg&s=huge", "GET", key))
    }

    @Test
    fun pathsStayInsideAndAwayFromBlockedPlaces() {
        for (bad in listOf("../x", "a/../b", "a/./b", "/a", "a/", "a//b", "a\\b", ".hidden", "a/.thumbnails/x", "a\u0000b", "a\nb",
            "Android/data", "android/DATA/com.x/f", "Android/obb/x", "x".repeat(256))) {
            assertNull(bad, PhoneFilesRules.segments(bad))
            assertEquals(bad, Request.Bad, PhoneFilesRules.request(base + "raw?path=" + java.net.URLEncoder.encode(bad, "UTF-8"), "GET", key))
        }
        assertEquals(Request.Bad, PhoneFilesRules.request(base + "list?dir=Android%2Fdata", "GET", key))
        assertNotNull(PhoneFilesRules.segments("Android/media/x"))
        assertNotNull(PhoneFilesRules.segments("Download/한글 문서 (2).hwp"))
        assertNull(PhoneFilesRules.segments(List(41) { "a" }.joinToString("/")))
        // 목록에서도 빠진다.
        assertFalse(PhoneFilesRules.visibleChild(listOf("Android"), "data"))
        assertFalse(PhoneFilesRules.visibleChild(listOf("Android"), "obb"))
        assertTrue(PhoneFilesRules.visibleChild(listOf("Android"), "media"))
        assertFalse(PhoneFilesRules.visibleChild(emptyList(), ".nomedia"))
        assertTrue(PhoneFilesRules.visibleChild(emptyList(), "Download"))
    }

    @Test
    fun resolveFollowsLinksOnlyInsideRoot() {
        val tmp = Files.createTempDirectory("pfiles").toFile()
        try {
            val root = File(tmp, "root").apply { mkdirs() }
            val outside = File(tmp, "outside").apply { mkdirs() }
            File(outside, "secret.txt").writeText("x")
            File(root, "Download").mkdirs()
            File(root, "Download/a.txt").writeText("a")
            File(root, "Android/data/app").mkdirs()
            File(root, "Android/data/app/f.txt").writeText("f")
            Files.createSymbolicLink(File(root, "Download/out").toPath(), outside.toPath())
            Files.createSymbolicLink(File(root, "Download/inner").toPath(), File(root, "Android/data").toPath())

            assertEquals(File(root, "Download/a.txt").canonicalFile, PhoneFilesRules.resolve(root, "Download/a.txt"))
            assertEquals(root.canonicalFile, PhoneFilesRules.resolve(root, "", dir = true))
            assertNull(PhoneFilesRules.resolve(root, ""))
            assertNull(PhoneFilesRules.resolve(root, "Download/out/secret.txt"))
            assertNull(PhoneFilesRules.resolve(root, "Download/out", dir = true))
            assertNull(PhoneFilesRules.resolve(root, "Download/inner/app/f.txt"))
            assertNull(PhoneFilesRules.resolve(root, "Android/data/app/f.txt"))
            assertNull(PhoneFilesRules.resolve(root, "../outside/secret.txt"))
        } finally {
            tmp.deleteRecursively()
        }
    }

    @Test
    fun relOfIsRootRelative() {
        val b = File("/storage/emulated/0")
        assertEquals("", PhoneFilesRules.relOf(b, File("/storage/emulated/0")))
        assertEquals("Download/a.pdf", PhoneFilesRules.relOf(b, File("/storage/emulated/0/Download/a.pdf")))
        assertNull(PhoneFilesRules.relOf(b, File("/storage/emulated/01/x")))
        assertNull(PhoneFilesRules.relOf(b, File("/data/data/kr.or.kptu.work/files/x")))
    }

    @Test
    fun listPageRequest() {
        // FILES-폰목록전부: offset·limit·sort·order. 모르는 값·넘는 한도는 거절.
        assertEquals(Request.List("DCIM/Camera", 3000, 500, "modified", true),
            PhoneFilesRules.request(base + "list?dir=DCIM%2FCamera&offset=3000&limit=500&sort=modified&order=desc", "GET", key))
        assertEquals(Request.List("", 0, 200, "name", false), PhoneFilesRules.request(base + "list?limit=200", "GET", key))
        for (q in listOf("offset=-1", "offset=a", "limit=0", "limit=3001", "sort=kind", "order=up", "page=2", "offset=12345678")) {
            assertEquals(q, Request.Bad, PhoneFilesRules.request(base + "list?" + q, "GET", key))
        }
    }

    @Test
    fun listPagesCoverWholeFolder() {
        // 가짜 폴더 14410장 + 폴더 2개: 머리 숫자는 전체, 쪽을 이어 받으면 빠짐·겹침 없이 끝까지.
        val list = (0 until 14410).map { Entry("DCIM/Camera/IMG_$it.jpg", "IMG_$it.jpg", false, 100L + it, 1_000_000L + (it * 7919L) % 14410, "image/jpeg") } +
            listOf(Entry("DCIM/Camera/b", "b", true, 0, 1, ""), Entry("DCIM/Camera/A", "A", true, 0, 2, ""))
        for ((sort, desc) in listOf("name" to false, "modified" to true, "size" to false)) {
            val got = ArrayList<String>()
            var offset: Int? = 0
            var pages = 0
            while (offset != null) {
                val o = MiniJson.obj(MiniJson.parse(PhoneFilesRules.listJson("DCIM/Camera", list, offset, 3000, sort, desc)))!!
                assertEquals(14412L, (o["total"] as Number).toLong())
                assertEquals(2L, (o["folders"] as Number).toLong())
                assertEquals(14410L, (o["files"] as Number).toLong())
                assertEquals(14410L, (o["images"] as Number).toLong())
                MiniJson.list(o["items"])!!.forEach { got.add(MiniJson.obj(it)!!["p"] as String) }
                offset = (o["next"] as Number?)?.toInt()
                assertEquals(offset != null, o["more"] as Boolean)
                pages++
            }
            assertEquals(5, pages)
            assertEquals(14412, got.size)
            assertEquals(14412, got.toSet().size)
            assertEquals(listOf("DCIM/Camera/A", "DCIM/Camera/b"), got.take(2))
            assertEquals(PhoneFilesRules.sortEntries(list, sort, desc).map { it.path }, got)
        }
        // 이름은 숫자를 수로: IMG_2 < IMG_10, 대소문자 무시.
        val names = PhoneFilesRules.sortEntries(list).filter { !it.dir }.take(3).map { it.name }
        assertEquals(listOf("IMG_0.jpg", "IMG_1.jpg", "IMG_2.jpg"), names)
        assertTrue(PhoneFilesRules.naturalCompare("img_2", "IMG_10") < 0)
        // 옛 화면(offset·limit 없음): 앞 3000줄 + more=true(지금 그대로), 전체 개수도 함께.
        val old = MiniJson.obj(MiniJson.parse(PhoneFilesRules.listJson("DCIM/Camera", list)))!!
        assertEquals(PhoneFilesRules.LIST_MAX, MiniJson.list(old["items"])!!.size)
        assertEquals(true, old["more"])
        assertEquals(3000L, (old["next"] as Number).toLong())
    }

    @Test
    fun listAndRecentJson() {
        val list = listOf(
            Entry("Download/b.pdf", "b.pdf", false, 10, 2000, "application/pdf"),
            Entry("Download/Zeta", "Zeta", true, 999, 1000, ""),
            Entry("Download/a\"q.hwp", "a\"q.hwp", false, -1, -5, "application/x-hwp"),
        )
        val json = PhoneFilesRules.listJson("Download", list)
        assertEquals(
            "{\"dir\":\"Download\",\"items\":[{\"p\":\"Download/Zeta\",\"n\":\"Zeta\",\"d\":true,\"s\":0,\"m\":1000}," +
                "{\"p\":\"Download/a\\\"q.hwp\",\"n\":\"a\\\"q.hwp\",\"d\":false,\"s\":0,\"m\":0,\"t\":\"application/x-hwp\"}," +
                "{\"p\":\"Download/b.pdf\",\"n\":\"b.pdf\",\"d\":false,\"s\":10,\"m\":2000,\"t\":\"application/pdf\"}],\"more\":false," +
                "\"next\":null,\"total\":3,\"folders\":1,\"files\":2,\"images\":0}",
            json,
        )
        val parsed = MiniJson.obj(MiniJson.parse(json))
        assertEquals(3, MiniJson.list(parsed?.get("items"))?.size)

        val recent = PhoneFilesRules.recentJson(
            list + Entry("Android/data/x/y.txt", "y.txt", false, 1, 9000, "text/plain") + Entry(".hidden/z.txt", "z.txt", false, 1, 8000, "text/plain"),
            2,
        )
        assertEquals(
            "{\"items\":[{\"p\":\"Download/b.pdf\",\"n\":\"b.pdf\",\"d\":false,\"s\":10,\"m\":2000,\"t\":\"application/pdf\"}," +
                "{\"p\":\"Download/a\\\"q.hwp\",\"n\":\"a\\\"q.hwp\",\"d\":false,\"s\":0,\"m\":0,\"t\":\"application/x-hwp\"}]}",
            recent,
        )
    }

    @Test
    fun joinRelAndMime() {
        assertEquals("Download/a.pdf", PhoneFilesRules.joinRel("Download/", "a.pdf"))
        assertEquals("a.pdf", PhoneFilesRules.joinRel("", "a.pdf"))
        assertNull(PhoneFilesRules.joinRel("Android/data/x/", "a.pdf"))
        assertNull(PhoneFilesRules.joinRel("Download/", null))
        assertEquals("application/x-hwp", PhoneFilesRules.mimeOf("문서.HWP"))
        assertEquals("application/pdf", PhoneFilesRules.mimeOf("a.pdf"))
        assertEquals("application/octet-stream", PhoneFilesRules.mimeOf("noext"))
    }

    @Test
    fun bridgeMessages() {
        assertEquals(PhoneFilesRules.Message.Hello, PhoneFilesRules.message("pfiles:hello"))
        assertEquals(PhoneFilesRules.Message.Ask, PhoneFilesRules.message("pfiles:ask"))
        assertNull(PhoneFilesRules.message("pfiles:write:x"))
        assertNull(PhoneFilesRules.message(null))
        // 열쇠는 켜져 있을 때만.
        assertEquals("pfiles:state:{\"v\":2,\"write\":true,\"del\":true,\"mv\":true,\"rmdir\":true,\"page\":true,\"apptrash\":true,\"filetrash\":true,\"can\":true,\"all\":false}", PhoneFilesRules.stateMessage(false, true, key))
        assertEquals("pfiles:state:{\"v\":2,\"write\":true,\"del\":true,\"mv\":true,\"rmdir\":true,\"page\":true,\"apptrash\":true,\"filetrash\":true,\"can\":false,\"all\":false}", PhoneFilesRules.stateMessage(true, false, key))
        assertEquals("pfiles:state:{\"v\":2,\"write\":true,\"del\":true,\"mv\":true,\"rmdir\":true,\"page\":true,\"apptrash\":true,\"filetrash\":true,\"can\":true,\"all\":true,\"key\":\"$key\"}", PhoneFilesRules.stateMessage(true, true, key))
    }

    @Test
    fun bridgeCodeKeepsSecrets() {
        // 로그에 파일 이름·경로를 쓰지 않는다(실패 종류·단계·예외 클래스 이름만), 서버로 보내지 않는다(네트워크 도구 없음).
        val text = File("src/main/java/kr/or/kptu/work/PhoneFiles.kt").readText()
        for (bad in listOf("OkHttp", "HttpURLConnection", "URL(", "Log.d", "Log.i", "Log.e", "printStackTrace", "e.message")) assertFalse(bad, text.contains(bad))
        val logs = Regex("Log\\.w\\(TAG, \"([^\"]*)\"").findAll(text).map { it.groupValues[1] }.toList()
        assertEquals(listOf("fail stage=\$stage kind=\${f.code} cls=\${PhoneMediaRules.safeDetail(detail)}"), logs)
        // 읽기 다리에는 쓰기 길이 없다(쓰기는 PhoneFilesWrite 한 곳).
        for (bad in listOf("FileOutputStream", ".delete(", ".renameTo(", ".mkdir")) assertFalse(bad, text.contains(bad))
    }

    // ── 3-③ 쓰기 ──

    @Test
    fun writesNeedConfirmAndSafeNames() {
        assertEquals(PhoneFilesRules.Write.Mkdir("Download", "새 폴더"), PhoneFilesRules.write("pfiles:op:{\"op\":\"mkdir\",\"dir\":\"Download\",\"name\":\"새 폴더\",\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Mkdir("", "가짜"), PhoneFilesRules.write("pfiles:op:{\"op\":\"mkdir\",\"name\":\"가짜\",\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Rename("Download/a.txt", "b (2).txt"), PhoneFilesRules.write("pfiles:op:{\"op\":\"rename\",\"path\":\"Download/a.txt\",\"name\":\"b (2).txt\",\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Trash(listOf("Download/a.txt")), PhoneFilesRules.write("pfiles:op:{\"op\":\"trash\",\"paths\":[\"Download/a.txt\",\"Download/a.txt\"],\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Begin("Download", "가짜.pdf", 10), PhoneFilesRules.write("pfiles:save:begin:{\"dir\":\"Download\",\"name\":\"가짜.pdf\",\"size\":10,\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Part("QUJD"), PhoneFilesRules.write("pfiles:save:part:QUJD"))
        assertEquals(PhoneFilesRules.Write.End, PhoneFilesRules.write("pfiles:save:end"))
        assertEquals(PhoneFilesRules.Write.Cancel, PhoneFilesRules.write("pfiles:save:cancel"))
        // confirm 없음·모양 틀림·막힌 곳·나쁜 이름은 받지 않는다.
        for (bad in listOf(
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"Download\",\"name\":\"x\"}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"Download\",\"name\":\"x\",\"confirm\":\"yes\"}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"Android\",\"name\":\"data\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"Android/data\",\"name\":\"x\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"../x\",\"name\":\"x\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"\",\"name\":\".hidden\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"\",\"name\":\"a/b\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"\",\"name\":\"a:b\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"\",\"name\":\"끝점.\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"mkdir\",\"dir\":\"\",\"name\":\" 앞빈칸\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"rename\",\"path\":\"Android/obb/x\",\"name\":\"y\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"rename\",\"path\":\"Android/x\",\"name\":\"data\",\"confirm\":true}",
            "pfiles:op:{\"op\":\"trash\",\"paths\":[],\"confirm\":true}",
            "pfiles:op:{\"op\":\"trash\",\"paths\":[\"../x\"],\"confirm\":true}",
            "pfiles:op:{\"op\":\"trash\",\"paths\":[1],\"confirm\":true}",
            "pfiles:op:{\"op\":\"purge\",\"paths\":[\"a\"],\"confirm\":true}",
            "pfiles:save:begin:{\"dir\":\"Download\",\"name\":\"a\",\"size\":-1,\"confirm\":true}",
            "pfiles:save:begin:{\"dir\":\"Download\",\"name\":\"a\",\"size\":1.5,\"confirm\":true}",
            "pfiles:save:begin:{\"dir\":\"Download\",\"name\":\"a\",\"size\":2000000000000,\"confirm\":true}",
            "pfiles:save:begin:{\"dir\":\"Download\",\"name\":\"a\",\"size\":1}",
            "pfiles:save:part:QUJ",
            "pfiles:save:part:",
            "pfiles:save:part:QU!D",
        )) assertNull(bad, PhoneFilesRules.write(bad))
        val trash = "pfiles:op:{\"op\":\"trash\",\"paths\":[" + (1..51).joinToString(",") { "\"a$it\"" } + "],\"confirm\":true}"
        assertNull(PhoneFilesRules.write(trash))
    }

    @Test
    fun numberedNameMatchesWebRule() {
        assertEquals("a.pdf", PhoneFilesRules.numbered("a.pdf", listOf("b.pdf")))
        assertEquals("a (2).pdf", PhoneFilesRules.numbered("a.pdf", listOf("A.PDF")))
        assertEquals("a (3).pdf", PhoneFilesRules.numbered("a.pdf", listOf("a.pdf", "a (2).pdf")))
        assertEquals("a (3).pdf", PhoneFilesRules.numbered("a (2).pdf", listOf("a (2).pdf")))
        assertEquals("폴더 (2)", PhoneFilesRules.numbered("폴더", listOf("폴더")))
        assertEquals(".x (2)", PhoneFilesRules.numbered(".x", listOf(".x")))
    }

    @Test
    fun savingCountsAndMessages() {
        val s = PhoneFilesRules.Saving(5)
        assertTrue(s.add(3)); assertFalse(s.complete); assertFalse(s.add(3)); assertTrue(s.add(2)); assertTrue(s.complete); assertFalse(s.add(0))
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"mkdir\",\"path\":\"Download/x\",\"count\":1}", PhoneFilesRules.doneMessage(true, "mkdir", "Download/x", 1))
        assertEquals("pfiles:done:{\"ok\":false,\"op\":\"trash\",\"count\":0,\"error\":\"refused\"}", PhoneFilesRules.doneMessage(false, "trash", error = "refused"))
        assertEquals("pfiles:save:{\"ok\":true,\"step\":\"end\",\"got\":0,\"path\":\"a (2).pdf\"}", PhoneFilesRules.saveMessage(true, "end", path = "a (2).pdf"))
        // 받는 동안 임시 파일은 점으로 시작해 목록·다리에서 보이지 않는다.
        assertFalse(PhoneFilesRules.visibleChild(listOf("Download"), PhoneFilesRules.TEMP_PREFIX + "abc"))
    }

    @Test
    fun writeCodeKeepsSecretsAndNeverPurges() {
        val text = File("src/main/java/kr/or/kptu/work/PhoneFilesWrite.kt").readText()
        for (bad in listOf("OkHttp", "HttpURLConnection", "URL(", "Log.d", "Log.i", "Log.e", "printStackTrace", "e.message", "deleteRecursively", "contentResolver.delete")) assertFalse(bad, text.contains(bad))
        // 지우는 것은 받다 만 임시 파일뿐(나머지는 안드로이드 휴지통 요청).
        assertEquals(listOf("s.temp.delete()", "s.temp.delete()", "s.temp.delete()"), Regex("[A-Za-z.]+\\.delete\\(\\)").findAll(text).map { it.value }.toList())
        val logs = Regex("Log\\.w\\(TAG, \"([^\"]*)\"").findAll(text).map { it.groupValues[1] }.toList()
        assertEquals(listOf("fail stage=\$stage cls=\${PhoneMediaRules.detailOf(e)}"), logs)
    }

    // S53-7 FILES-이폰지우기: 확인 창은 사진·동영상·음악 모음 주소만 받는다. PF2(요청 #4196): 나머지(문서·PDF·없음)와 색인에 없는 파일은 경로로 앱 휴지통.
    @Test
    fun trashWayByMediaType() {
        assertEquals(PhoneFilesRules.TrashWay.IMAGE, PhoneFilesRules.trashWay(1))
        assertEquals(PhoneFilesRules.TrashWay.AUDIO, PhoneFilesRules.trashWay(2))
        assertEquals(PhoneFilesRules.TrashWay.VIDEO, PhoneFilesRules.trashWay(3))
        for (t in listOf(null, 0, 4, 5, 6, 99)) assertEquals(PhoneFilesRules.TrashWay.APP, PhoneFilesRules.trashWay(t))
        // 색인에 없는 파일(.hwp 등) = missing이 아니라 앱 휴지통. 색인에 사진으로 있으면 안드로이드 휴지통.
        assertEquals(PhoneFilesRules.TrashWay.APP, PhoneFilesRules.trashWayOf(null))
        assertEquals(PhoneFilesRules.TrashWay.IMAGE, PhoneFilesRules.trashWayOf(7L to 1))
        assertEquals(PhoneFilesRules.TrashWay.APP, PhoneFilesRules.trashWayOf(8L to 6))
        // 색인을 기다려 볼 파일은 이름이 사진·동영상·음악인 것만(문서는 기다리지 않고 바로 앱 휴지통).
        for (n in listOf("a.jpg", "b.MP4", "c.m4a")) assertTrue(n, PhoneFilesRules.mediaByName(n))
        for (n in listOf("가짜.hwp", "b.pdf", "c", "d.zip")) assertFalse(n, PhoneFilesRules.mediaByName(n))
    }

    @Test
    fun trashDoneSaysWhy() {
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"trash\",\"count\":3}", PhoneFilesRules.trashDone(3, refused = false, missing = 0))
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"trash\",\"count\":2,\"ids\":[\"1764000000000-0000000a\"]}", PhoneFilesRules.trashDone(2, refused = false, missing = 0, ids = listOf("1764000000000-0000000a")))
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"trash\",\"count\":2,\"error\":\"write\"}", PhoneFilesRules.trashDone(2, refused = false, missing = 1, failed = "write"))
        assertEquals("pfiles:done:{\"ok\":true,\"op\":\"trash\",\"count\":2,\"error\":\"not_found\"}", PhoneFilesRules.trashDone(2, refused = false, missing = 1))
        assertEquals("pfiles:done:{\"ok\":false,\"op\":\"trash\",\"count\":0,\"error\":\"refused\"}", PhoneFilesRules.trashDone(0, refused = true, missing = 0))
        assertEquals("pfiles:done:{\"ok\":false,\"op\":\"trash\",\"count\":0,\"error\":\"blocked\"}", PhoneFilesRules.trashDone(0, refused = false, missing = 0, failed = "blocked"))
        assertEquals("pfiles:done:{\"ok\":false,\"op\":\"trash\",\"count\":0,\"error\":\"not_found\"}", PhoneFilesRules.trashDone(0, refused = false, missing = 1))
        assertEquals("pfiles:done:{\"ok\":false,\"op\":\"trash\",\"count\":0,\"error\":\"write\"}", PhoneFilesRules.trashDone(0, refused = false, missing = 0))
    }

    // FILES-옮기기한도없앰(0.5.33): 폰 안 옮기기·빈 폴더 지우기 다리.
    @Test
    fun moveAndRmdirOps() {
        val mv = PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A컷\",\"dir\":\"DCIM/웨딩\",\"confirm\":true}")
        assertEquals(PhoneFilesRules.Write.Move("DCIM/A컷", "DCIM/웨딩", false), mv)
        assertEquals(PhoneFilesRules.Write.Move("DCIM/A컷", "", true),
            PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A컷\",\"dir\":\"\",\"numbered\":true,\"confirm\":true}"))
        // 사람이 누르지 않은 것·자기 안으로·숨김·막힌 곳은 받지 않는다.
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A\",\"dir\":\"DCIM\"}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A\",\"dir\":\"DCIM/A/B\",\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A\",\"dir\":\"DCIM/A\",\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/.x\",\"dir\":\"DCIM\",\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"move\",\"path\":\"DCIM/A\",\"dir\":\"Android/data\",\"confirm\":true}"))
        assertEquals(PhoneFilesRules.Write.Rmdir(listOf("DCIM/빈 폴더")),
            PhoneFilesRules.write("pfiles:op:{\"op\":\"rmdir\",\"paths\":[\"DCIM/빈 폴더\"],\"confirm\":true}"))
        // 맨 위 표준 폴더는 지우지 않는다.
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"rmdir\",\"paths\":[\"DCIM\"],\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"rmdir\",\"paths\":[\"download\"],\"confirm\":true}"))
        assertNull(PhoneFilesRules.write("pfiles:op:{\"op\":\"rmdir\",\"paths\":[],\"confirm\":true}"))
    }

    @Test
    fun removeEmptyOnlyRemovesEmptyFolders() {
        val root = Files.createTempDirectory("rm").toFile()
        try {
            // 빈 폴더(하위 빈 폴더 포함)는 통째로 사라진다.
            val empty = File(root, "빈").apply { mkdirs() }
            File(empty, "a/b").mkdirs(); File(empty, "c").mkdirs()
            val r1 = PhoneFilesRules.removeEmpty(empty)
            assertTrue(r1.gone); assertEquals(4, r1.folders); assertFalse(empty.exists())
            // 파일이 하나라도 있으면 그 폴더와 위 폴더는 남고, 파일은 그대로다. 빈 형제 폴더만 지운다.
            val full = File(root, "찬").apply { mkdirs() }
            File(full, "x").mkdirs(); File(full, "y/z").mkdirs()
            val kept = File(full, "y/z/사진.jpg").apply { writeText("1") }
            val r2 = PhoneFilesRules.removeEmpty(full)
            assertFalse(r2.gone); assertEquals("not_empty", r2.why); assertEquals(1, r2.folders)
            assertTrue(kept.exists()); assertFalse(File(full, "x").exists()); assertTrue(File(full, "y/z").exists())
            // 안드로이드 휴지통에 든 파일(.trashed-…)만 남은 폴더는 지우지 않고 trashed.
            val tr = File(root, "휴").apply { mkdirs() }
            File(tr, ".trashed-1700000000-a.jpg").writeText("1")
            val r3 = PhoneFilesRules.removeEmpty(tr)
            assertFalse(r3.gone); assertEquals("trashed", r3.why); assertTrue(File(tr, ".trashed-1700000000-a.jpg").exists())
            // 바로 가기(심볼릭 링크)는 따라가지 않는다: 링크 너머 빈 폴더는 그대로.
            val far = File(root, "먼").apply { mkdirs() }
            val lk = File(root, "링").apply { mkdirs() }
            Files.createSymbolicLink(File(lk, "to").toPath(), far.toPath())
            val r4 = PhoneFilesRules.removeEmpty(lk)
            assertFalse(r4.gone); assertTrue(far.exists())
        } finally {
            root.deleteRecursively()
        }
    }
}
