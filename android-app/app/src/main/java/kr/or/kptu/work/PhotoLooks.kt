package kr.or.kptu.work

import android.content.Context
import android.os.SystemClock
import android.util.Log
import android.util.Size
import java.io.File

/**
 * PHO5 ⑤(요청 #4092 ④, 설계 docs/design/photo-similar-words.md): 생김새가 닮은 폰 사진 찾기. 규칙은 PhotoLooksRules(JVM 시험).
 * - 찾는 말 만들기(PhotoWordsWorker)와 같은 작업·같은 스위치·같은 사진 뜻 모델로 돈다. 찾는 말을 만들며 나온 사진 숫자 묶음은 그대로 쓰고,
 *   이미 찾는 말을 만든 사진은 작은 그림(loadThumbnail, 원본 안 읽음)으로 숫자 묶음만 다시 만든다(글자 인식 안 함).
 * - 숫자 묶음은 서버 본인 칸(app_photo_looks)에 넣고, 폰 사본(8비트, 앱 전용·백업 제외)으로 닮은 사진을 골라 서버(app_photo_alikes)에 적는다.
 * - 폰 사본이 없으면(앱을 다시 깔았거나 데이터를 지움) 서버에서 먼저 받아 온다(결정 3 (나) — 다시 계산하지 않게).
 * - 사진·숫자 묶음·열쇠는 로그에 남기지 않는다.
 */
object PhotoLooks {
    private const val FILE = "photo-looks.bin"
    private const val TAG = "PhotoLooks"

    private fun file(ctx: Context) = File(ctx.noBackupFilesDir, FILE)

    fun load(ctx: Context): PhotoLooksRules.Store? = try {
        val f = file(ctx)
        if (f.isFile) PhotoLooksRules.Store.decode(f.readBytes()) else null
    } catch (e: Exception) {
        Log.w(TAG, "load " + e.javaClass.simpleName)
        null
    }

    /** 사본 쓰기(임시 파일 → 이름 바꾸기, 반쯤 쓴 파일이 남지 않게). */
    fun save(ctx: Context, store: PhotoLooksRules.Store) {
        val f = file(ctx)
        val tmp = File(f.parentFile, "$FILE.tmp")
        tmp.writeBytes(store.encode())
        if (!tmp.renameTo(f)) {
            f.delete()
            tmp.renameTo(f)
        }
    }

    /** 숫자 묶음을 더 만들 사진이 있는지(또는 아직 서버에서 받아 오지 않았는지). 큰 모델을 열기 전에 본다. */
    fun pending(ctx: Context, ids: List<Long>, ver: String): Boolean {
        val s = load(ctx) ?: return true
        if (s.ver != ver) return true
        return PhotoLooksRules.plan(ids, s, 1).isNotEmpty()
    }

    /**
     * 한 번 돌기(남은 시간까지). cache = 이번에 찾는 말을 만들며 나온 사진 숫자 묶음.
     * 끝 모양: 다 함(Finished)·남음(Leftover)·서버 실패(SendFailed)·로그인 풀림(SignedOut).
     * 서버가 받은 묶음만 사본에 남긴다(받지 못한 묶음은 다음에 다시 만든다).
     */
    fun pass(
        ctx: Context,
        clip: PhotoClip,
        session: WidgetSession,
        list: List<PhoneMediaRules.Media>,
        cache: Map<Long, FloatArray>,
        until: Long,
        stopped: () -> Boolean,
    ): PhotoWordsRules.End {
        val dim = clip.dim
        if (dim !in 1..PhotoLooksRules.DIM_MAX) return PhotoWordsRules.End.Finished
        val ver = PhotoLooksRules.modelVer(clip.lock.scanVersion)
        val ids = list.map { it.id }
        val byId = list.associateBy { it.id }
        val keep = ids.toHashSet()
        val store: PhotoLooksRules.Store = load(ctx)?.takeIf { it.ver == ver && it.dim == dim } ?: run {
            val got = when (val r = restore(session, ver, dim, keep)) {
                is Restore.Got -> r.store
                // 서버 표가 아직 없음(DB 적용 전): 이 기능만 조용히 쉰다(찾는 말은 그대로).
                Restore.Missing -> return PhotoWordsRules.End.Finished
                Restore.Failed -> return PhotoWordsRules.End.SendFailed
            }
            // 판이 바뀌었으면 옛 판 숫자 묶음을 지운다(덤 — 실패해도 다음 판에서 다시).
            WidgetGuard.run { session.prunePhotoLooks(ver) }
            save(ctx, got)
            got
        }
        var changed = store.retain(keep) > 0
        try {
            for (chunk in PhotoLooksRules.plan(ids, store).chunked(PhotoLooksRules.BATCH)) {
                val rows = ArrayList<PhotoLooksRules.Look>()
                val made = LinkedHashMap<Long, ByteArray>()
                for (id in chunk) {
                    if (stopped() || SystemClock.elapsedRealtime() > until) break
                    val m = byId[id] ?: continue
                    val v = cache[id] ?: lookOrNull(ctx, clip, m)
                    val q = v?.let(PhotoLooksRules::quantize)
                    val hex = v?.let(PhotoLooksRules::encodeVec)
                    if (q == null || hex == null) {
                        // 읽지 못한 사진(지워짐·깨짐)은 0 숫자 묶음으로 사본에만 둔다(닮은 사진이 되지 않고, 다음에 다시 막히지 않게).
                        made[id] = ByteArray(dim)
                        continue
                    }
                    if (q.size != dim) continue
                    rows += PhotoLooksRules.Look(id, hex)
                    made[id] = q
                }
                if (made.isEmpty()) break
                val sent = session.sendPhotoLooks(ver, rows)
                if (sent != PhotoWordsRules.Sent.Ok) return endOf(sent)
                for ((id, q) in made) store.put(id, q)
                val alikes = LinkedHashMap<Long, List<PhotoLooksRules.Alike>>()
                for (r in rows) alikes[r.id] = store.top(made.getValue(r.id), r.id)
                val sentAlikes = session.sendPhotoAlikes(ver, alikes)
                if (sentAlikes != PhotoWordsRules.Sent.Ok) {
                    // 닮은 사진을 못 적었으면 이 묶음을 사본에서 빼 다음에 다시(숫자 묶음 넣기는 겹침 무시라 해가 없음).
                    store.drop(made.keys)
                    return endOf(sentAlikes)
                }
                changed = true
                if (made.size < chunk.size) break
            }
        } finally {
            if (changed) WidgetGuard.run { save(ctx, store) }
        }
        return if (PhotoLooksRules.plan(ids, store, 1).isEmpty()) PhotoWordsRules.End.Finished else PhotoWordsRules.End.Leftover
    }

    private fun endOf(sent: PhotoWordsRules.Sent): PhotoWordsRules.End = when (sent) {
        PhotoWordsRules.Sent.SignedOut -> PhotoWordsRules.End.SignedOut
        else -> PhotoWordsRules.End.SendFailed
    }

    private sealed class Restore {
        class Got(val store: PhotoLooksRules.Store) : Restore()
        object Missing : Restore()
        object Failed : Restore()
    }

    /** 서버의 내 숫자 묶음(같은 모델 판·폰 사진)을 쪽마다 받아 사본으로. 이 폰에 없는 사진은 버린다. */
    private fun restore(session: WidgetSession, ver: String, dim: Int, keep: Set<Long>): Restore {
        val store = PhotoLooksRules.Store(ver, dim)
        for (page in 0 until PhotoLooksRules.MAX_PAGES) {
            val (sent, body) = WidgetGuard.get { session.readPhotoLooks(ver, page * PhotoLooksRules.PAGE) } ?: return Restore.Failed
            if (PhotoLooksRules.missingTable(sent)) return Restore.Missing
            if (sent != PhotoWordsRules.Sent.Ok) return Restore.Failed
            val got = PhotoLooksRules.readPage(body, dim) ?: return Restore.Failed
            for ((id, v) in got.rows) if (id in keep) PhotoLooksRules.quantize(v)?.let { store.put(id, it) }
            if (got.count < PhotoLooksRules.PAGE) break
        }
        return Restore.Got(store)
    }

    private fun lookOrNull(ctx: Context, clip: PhotoClip, m: PhoneMediaRules.Media): FloatArray? = WidgetGuard.get {
        val side = PhotoWordsRules.THUMB
        val bitmap = ctx.contentResolver.loadThumbnail(PhoneMedia.uriOf(m), Size(side, side), null)
        try {
            clip.look(bitmap)
        } finally {
            bitmap.recycle()
        }
    }
}
