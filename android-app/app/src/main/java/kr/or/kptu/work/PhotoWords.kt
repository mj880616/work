package kr.or.kptu.work

import android.content.Context
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import java.util.concurrent.TimeUnit

/**
 * S73-132 PHOTO-찾는말 ④: 폰 사진 찾는 말 만들기(규칙은 PhotoWordsRules, JVM 시험).
 * - 폰 앱 설정 줄 '폰 사진 찾는 말 만들기'(기본 켬, 사용자 결정 2026-11-30). 켜져 있고 폰 사진 보기가 있는 판(github)이면 WorkManager 주기 작업을 건다.
 * - 작업은 배터리 부족 아님·인터넷 연결일 때 돈다(충전·기기 쉼 조건 없음, 사용자 결정 2026-12-02). 6시간 주기(안전망) + 사진이 남으면 1분 뒤 바로 이어 하는 한 번짜리 작업, 한 번에 사진 300장 또는 8분.
 * - 서버 저장·사진 목록 읽기 실패는 Result.retry()(지수 간격)로 이어 한다. 로그인 풀림·사진 접근 없음은 앱을 열 때 다시 건다.
 * - 사진마다 작은 그림(loadThumbnail, 원본 안 읽음)을 ML Kit 이미지 라벨링(앱에 묶인 기본 모델 — 인식에 네트워크 안 씀)으로 보고,
 *   낱말 표(assets words.json = 저장소 app/photo-labels/words.json)에 있는 라벨만 한국어 찾는 말로 바꿔 위젯 세션으로 서버 표에 넣는다.
 * - 진행 위치는 앱 전용 설정 파일에(이 폰 사진 번호 기준 작업 위치 — 서버에 둘 사용자 데이터가 아님). 앱 저장 공간은 백업에서 빠진다.
 * - 사진·작은 그림·인식 결과는 로그에 남기지 않는다.
 */
object PhotoWords {
    private const val WORK = "photo-words"
    private const val PREFS = "photo_words"
    private const val KEY_ON = "on"
    private const val KEY_PROGRESS = "progress"
    const val TAG = "PhotoWords"

    /** 이 판에 기능이 있는지(플레이 판은 폰 사진 보기가 없어 사진 권한도 없다). */
    val available: Boolean get() = BuildConfig.PHONE_GALLERY

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** 스위치(기본 켬). */
    fun isOn(context: Context): Boolean = available && prefs(context).getBoolean(KEY_ON, true)

    fun setOn(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_ON, on).apply()
        sync(context)
    }

    fun progress(context: Context): PhotoWordsRules.Progress = PhotoWordsRules.decode(prefs(context).getString(KEY_PROGRESS, null))

    fun saveProgress(context: Context, p: PhotoWordsRules.Progress) {
        prefs(context).edit().putString(KEY_PROGRESS, PhotoWordsRules.encode(p)).apply()
    }

    private fun constraints(): Constraints {
        val c = PhotoWordsRules.CONDITIONS
        return Constraints.Builder()
            .setRequiresBatteryNotLow(c.batteryNotLow)
            .setRequiredNetworkType(if (c.network) NetworkType.CONNECTED else NetworkType.NOT_REQUIRED)
            .build()
    }

    /** 앱을 열 때와 스위치를 바꿀 때: 켜져 있으면 주기 작업(안전망)을 걸고(이미 있으면 조건만 새 값으로, 다음 실행 때는 그대로) 바로 한 번 시작하며, 꺼져 있으면 둘 다 지운다. 이미 올린 말은 그대로. */
    fun sync(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        if (!isOn(context)) {
            wm.cancelUniqueWork(WORK)
            wm.cancelUniqueWork(PhotoWordsRules.MORE_WORK)
            return
        }
        val c = PhotoWordsRules.CONDITIONS
        val req = PeriodicWorkRequest.Builder(PhotoWordsWorker::class.java, c.periodHours, TimeUnit.HOURS)
            .setConstraints(constraints())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, PhotoWordsRules.BACKOFF_MIN, TimeUnit.MINUTES)
            .build()
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, req)
        enqueueMore(context, 0L, ExistingWorkPolicy.KEEP)
    }

    /** 이번 몫을 마치고 사진이 남았을 때: 조금 뒤 바로 이어 한다(6시간 주기를 기다리지 않는다). 이미 걸려 있으면 그대로 둔다. */
    fun continueSoon(context: Context) = enqueueMore(context, PhotoWordsRules.MORE_DELAY_MIN, ExistingWorkPolicy.APPEND_OR_REPLACE)

    private fun enqueueMore(context: Context, delayMin: Long, policy: ExistingWorkPolicy) {
        val req = OneTimeWorkRequest.Builder(PhotoWordsWorker::class.java)
            .setConstraints(constraints())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, PhotoWordsRules.BACKOFF_MIN, TimeUnit.MINUTES)
            .setInitialDelay(delayMin, TimeUnit.MINUTES)
            .build()
        // 앱 열 때(KEEP)는 이미 걸린 것을 건드리지 않고, 도는 작업 안(APPEND_OR_REPLACE)에서는 자기 뒤에 새 한 건이 이어지게 한다(KEEP이면 도는 자기 이름에 막혀 이어짐이 사라진다).
        WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(PhotoWordsRules.MORE_WORK, policy, req)
    }

    /** 폰 사진 번호(사진만, 동영상 빼고). 못 읽으면 null. */
    fun photoIds(context: Context): List<PhoneMediaRules.Media>? = try {
        PhoneMedia.all(context, fresh = true).filter { !it.video }
    } catch (_: Exception) {
        null
    }

    fun ready(context: Context): String = when {
        PhoneMedia.access(context) == PhoneMediaRules.Access.NONE -> "access"
        !BackUpload.signedIn(context) -> "signin"
        else -> "ok"
    }

    /** 설정 줄에 보낼 상태 글(뒤 스레드에서 부른다 — 사진 목록 읽기). */
    fun stateMessage(context: Context): String {
        if (!available) return PhotoWordsRules.NONE_MESSAGE
        val ready = WidgetGuard.get { ready(context) } ?: "access"
        val list = if (ready == "access") emptyList() else photoIds(context).orEmpty()
        val ids = list.map { it.id }
        val p = progress(context)
        val (done, total) = PhotoWordsRules.counted(ids, p)
        return PhotoWordsRules.stateMessage(isOn(context), ready, done, total)
    }

    fun loadTable(context: Context): PhotoWordsRules.Table? = try {
        context.assets.open(PhotoWordsRules.TABLE_ASSET).use { PhotoWordsRules.table(it.readBytes().toString(Charsets.UTF_8)) }
    } catch (e: Exception) {
        Log.w(TAG, "table " + e.javaClass.simpleName)
        null
    }
}

/** 한 번 돌기: 새 사진 먼저, 그다음 처음 전체의 남은 것. CHUNK장마다 서버에 보내고 받은 만큼 진행 위치를 옮긴다. 끝나면 남았는지·실패인지에 따라 이어 하기·다시 시도를 정한다(PhotoWordsRules.decide). */
class PhotoWordsWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val d = PhotoWordsRules.decide(run(ctx))
        if (d.chain) PhotoWords.continueSoon(ctx)
        return if (d.verdict == PhotoWordsRules.Verdict.Retry) Result.retry() else Result.success()
    }

    private fun run(ctx: Context): PhotoWordsRules.End {
        if (!PhotoWords.isOn(ctx)) return PhotoWordsRules.End.Blocked
        if (PhotoWords.ready(ctx) != "ok") return PhotoWordsRules.End.Blocked
        val table = PhotoWords.loadTable(ctx) ?: return PhotoWordsRules.End.Blocked
        val list = PhotoWords.photoIds(ctx) ?: return PhotoWordsRules.End.ListFailed
        val byId = list.associateBy { it.id }
        val ids = list.map { it.id }
        var p = PhotoWordsRules.begin(ids, PhotoWords.progress(ctx), table.version)
        PhotoWords.saveProgress(ctx, p)
        val todo = PhotoWordsRules.plan(ids, p)
        if (todo.isEmpty()) return PhotoWordsRules.End.Finished
        val session = WidgetGuard.get { WidgetHub.session(ctx) } ?: return PhotoWordsRules.End.SignedOut
        val until = SystemClock.elapsedRealtime() + PhotoWordsRules.RUN_MS
        // 문턱은 낱말 표 값(ML Kit도 같은 값으로 먼저 거른다). 모델은 앱에 묶인 기본 모델 — 인식에 네트워크를 쓰지 않는다.
        val labeler = ImageLabeling.getClient(ImageLabelerOptions.Builder().setConfidenceThreshold(table.minScore).build())
        try {
            for (chunk in todo.chunked(PhotoWordsRules.CHUNK)) {
                val done = ArrayList<Long>()
                val rows = ArrayList<PhotoWordsRules.Row>()
                for (id in chunk) {
                    if (isStopped || SystemClock.elapsedRealtime() > until) break
                    val m = byId[id] ?: continue
                    val labels = WidgetGuard.get { label(ctx, labeler, m) }
                    // 읽지 못한 사진(지워짐·깨짐)도 본 것으로 친다(다음에 막히지 않게). 다시 보내도 겹침 무시.
                    if (labels != null) rows += PhotoWordsRules.rows(id, PhotoWordsRules.day(m.takenMs), PhotoWordsRules.words(labels, table))
                    done += id
                }
                if (done.isEmpty()) break
                val sent = session.sendPhotoWords(rows)
                if (sent == PhotoWordsRules.Sent.Ok) {
                    p = PhotoWordsRules.advance(p, done, ids)
                    PhotoWords.saveProgress(ctx, p)
                } else {
                    // 로그인이 풀렸거나 서버·인터넷이 안 되면 멈춘다(진행 위치는 받은 데까지). 실패는 다시 시도, 로그인 풀림은 사용자가 풀어야 한다.
                    if (sent is PhotoWordsRules.Sent.Failed) Log.w(PhotoWords.TAG, "send " + sent.reason)
                    return PhotoWordsRules.endOf(sent, ids, p)
                }
                if (done.size < chunk.size) break
            }
        } finally {
            WidgetGuard.run { labeler.close() }
        }
        return PhotoWordsRules.endOf(null, ids, p)
    }

    private fun label(ctx: Context, labeler: com.google.mlkit.vision.label.ImageLabeler, m: PhoneMediaRules.Media): List<PhotoWordsRules.Label> {
        val side = PhotoWordsRules.THUMB
        val bitmap = ctx.contentResolver.loadThumbnail(PhoneMedia.uriOf(m), Size(side, side), null)
        try {
            val found = Tasks.await(labeler.process(InputImage.fromBitmap(bitmap, 0)), 30, TimeUnit.SECONDS)
            return found.map { PhotoWordsRules.Label(it.text, it.index, it.confidence) }
        } finally {
            bitmap.recycle()
        }
    }
}
