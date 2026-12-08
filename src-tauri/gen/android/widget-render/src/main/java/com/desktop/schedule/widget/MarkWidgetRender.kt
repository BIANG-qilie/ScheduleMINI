package com.desktop.schedule.widget

import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.util.Calendar
import kotlin.math.max
import kotlin.math.round

data class MarkAnniversary(
    val id: String,
    val name: String,
    val date: String,
    val yearly: Boolean,
)

data class MarkWindow(
    val startDate: String,
    val start: String,
    val endDate: String,
    val end: String,
)

data class MarkCountdown(
    val id: String,
    val title: String,
    val tagColor: String,
    val ownerColor: String,
    val continues: Boolean,
    val fallbackEndDate: String,
    val windows: List<MarkWindow>,
)

data class MarkSnapshot(
    val version: Int,
    val untilMs: Long,
    val anniversaries: List<MarkAnniversary>,
    val countdowns: List<MarkCountdown>,
)

sealed class MarkFace {
    data class Empty(val message: String) : MarkFace()
    data class AnniversaryCount(val days: Int, val title: String) : MarkFace()
    data class AnniversaryToday(val phrase: String, val title: String) : MarkFace()
    data class CountdownDays(
        val days: Int,
        val title: String,
        val tagColor: String,
        val ownerColor: String,
    ) : MarkFace()
    data class CountdownClock(
        val hours: Int,
        val minutes: Int,
        val title: String,
        val tagColor: String,
        val ownerColor: String,
    ) : MarkFace()
    object During : MarkFace()
    data class Ended(val sentence: String, val title: String) : MarkFace()
}

/** 与 src/lib/mark-widget.ts 的 renderMarkPin / nextMarkBoundary 同一规则。 */
object MarkWidgetRender {
    const val EMPTY_ANNIVERSARY = "还没有纪念日"
    const val EMPTY_COUNTDOWN = "还没有倒数日"
    const val STALE = "打开念念笔记更新"
    const val DURING = "进行中"
    private const val DAY_MS = 86_400_000L

    fun parse(json: String): MarkSnapshot? {
        return try {
            val root = JSONObject(json)
            if (root.optInt("version") != 1) return null
            if (!root.has("anniversaries") && !root.has("countdowns")) return null
            MarkSnapshot(
                version = 1,
                untilMs = root.optLong("untilMs"),
                anniversaries = anniversaries(root.optJSONArray("anniversaries")),
                countdowns = countdowns(root.optJSONArray("countdowns")),
            )
        } catch (_: JSONException) {
            null
        }
    }

    fun render(snapshot: MarkSnapshot?, pin: MarkPin, nowMs: Long): MarkFace {
        if (snapshot == null || snapshot.version != 1) return empty(pin)
        if (pin.kind == "anniversary") {
            val item = snapshot.anniversaries.firstOrNull { it.id == pin.id } ?: return empty(pin)
            return anniversaryFace(item, todayKey(nowMs))
        }
        val item = snapshot.countdowns.firstOrNull { it.id == pin.id } ?: return empty(pin)
        return countdownFace(item, nowMs)
    }

    fun choiceLabel(item: MarkAnniversary, nowMs: Long): String {
        return when (val face = anniversaryFace(item, todayKey(nowMs))) {
            is MarkFace.AnniversaryToday -> "${face.phrase} ${face.title}"
            is MarkFace.AnniversaryCount -> face.title
            else -> item.name
        }
    }

    fun nextBoundary(snapshot: MarkSnapshot?, pins: List<MarkPin>, nowMs: Long): Long? {
        if (snapshot == null || snapshot.version != 1) return null
        var best = Long.MAX_VALUE
        fun consider(time: Long) {
            if (time > nowMs && time < best) best = time
        }
        for (pin in pins) {
            if (pin.kind == "anniversary") {
                if (snapshot.anniversaries.any { it.id == pin.id }) consider(nextMidnight(nowMs))
                continue
            }
            val item = snapshot.countdowns.firstOrNull { it.id == pin.id } ?: continue
            val windows = resolved(item)
            val current = windows.firstOrNull { nowMs >= it.start && nowMs < it.end }
            if (current != null) {
                consider(current.end)
                continue
            }
            val next = windows.firstOrNull { it.start > nowMs } ?: continue
            consider(next.start)
            val days = ((next.start - nowMs) / DAY_MS).toInt()
            if (days >= 1) {
                val dropAt = next.start - days * DAY_MS
                consider(if (dropAt > nowMs) dropAt else nowMs + 1000L)
                consider(nextMidnight(nowMs))
            } else {
                consider(nextMinute(nowMs))
            }
        }
        return if (best == Long.MAX_VALUE) null else best
    }

    fun bind(views: RemoteViews, face: MarkFace, night: Boolean) {
        views.setContentDescription(R.id.mark_root, reading(face))
        when (face) {
            is MarkFace.Empty -> {
                show(views, R.id.mark_header, false)
                show(views, R.id.mark_rail, false)
                show(views, R.id.mark_body, false)
                show(views, R.id.mark_empty, true)
                views.setTextViewText(R.id.mark_empty, face.message)
            }
            is MarkFace.AnniversaryCount -> {
                showCount(views, "纪念日", face.days, face.title, null, null, night)
            }
            is MarkFace.AnniversaryToday -> {
                showPhrase(views, "纪念日", face.phrase, face.title, rose = true, during = false, night = night)
            }
            is MarkFace.CountdownDays -> {
                showCount(views, "倒数日", face.days, face.title, face.tagColor, face.ownerColor, night)
            }
            is MarkFace.CountdownClock -> {
                show(views, R.id.mark_empty, false)
                show(views, R.id.mark_header, true)
                show(views, R.id.mark_body, true)
                show(views, R.id.mark_phrase, false)
                show(views, R.id.mark_number_row, false)
                show(views, R.id.mark_clock, true)
                show(views, R.id.mark_title, true)
                views.setTextViewText(R.id.mark_kicker, "倒数日")
                views.setTextViewText(R.id.mark_hours, face.hours.toString())
                views.setTextViewText(R.id.mark_minutes, face.minutes.toString())
                views.setTextViewText(R.id.mark_title, face.title)
                tintMark(views, face.tagColor, face.ownerColor, night)
            }
            MarkFace.During -> {
                showPhrase(views, "", DURING, "", rose = false, during = true, night = night)
            }
            is MarkFace.Ended -> {
                showPhrase(views, "倒数日", face.sentence, face.title, rose = false, during = false, night = night)
            }
        }
    }

    fun reading(face: MarkFace): String {
        return when (face) {
            is MarkFace.Empty -> face.message
            is MarkFace.AnniversaryCount -> "${face.days} 天 ${face.title}"
            is MarkFace.AnniversaryToday -> "${face.phrase} ${face.title}"
            is MarkFace.CountdownDays -> "${face.days} 天 ${face.title}"
            is MarkFace.CountdownClock -> "${face.hours} 小时 ${face.minutes} 分 ${face.title}"
            MarkFace.During -> DURING
            is MarkFace.Ended -> face.sentence
        }
    }

    private fun showCount(
        views: RemoteViews,
        kicker: String,
        days: Int,
        title: String,
        tagColor: String?,
        ownerColor: String?,
        night: Boolean,
    ) {
        show(views, R.id.mark_empty, false)
        show(views, R.id.mark_header, true)
        show(views, R.id.mark_body, true)
        show(views, R.id.mark_phrase, false)
        show(views, R.id.mark_number_row, true)
        show(views, R.id.mark_clock, false)
        show(views, R.id.mark_title, true)
        views.setTextViewText(R.id.mark_kicker, kicker)
        views.setTextViewText(R.id.mark_number, days.toString())
        views.setTextViewText(R.id.mark_unit, "天")
        views.setTextViewText(R.id.mark_title, title)
        tintMark(views, tagColor, ownerColor, night)
    }

    private fun showPhrase(
        views: RemoteViews,
        kicker: String,
        phrase: String,
        title: String,
        rose: Boolean,
        during: Boolean,
        night: Boolean,
    ) {
        val bare = kicker.isEmpty()
        show(views, R.id.mark_empty, false)
        show(views, R.id.mark_header, !bare)
        show(views, R.id.mark_rail, false)
        show(views, R.id.mark_owner, false)
        show(views, R.id.mark_body, true)
        show(views, R.id.mark_phrase, true)
        show(views, R.id.mark_number_row, false)
        show(views, R.id.mark_clock, false)
        show(views, R.id.mark_title, title.isNotEmpty())
        if (!bare) views.setTextViewText(R.id.mark_kicker, kicker)
        views.setTextViewText(R.id.mark_phrase, phrase)
        views.setTextViewTextSize(
            R.id.mark_phrase,
            TypedValue.COMPLEX_UNIT_SP,
            if (during) 28f else 20f,
        )
        views.setInt(R.id.mark_phrase, "setMaxLines", 3)
        views.setTextViewText(R.id.mark_title, title)
        views.setInt(
            R.id.mark_phrase,
            "setBackgroundResource",
            if (rose) R.drawable.widget_rose_pill else android.R.color.transparent,
        )
        views.setInt(
            R.id.mark_phrase,
            "setPaintFlags",
            if (during) Paint.UNDERLINE_TEXT_FLAG or Paint.ANTI_ALIAS_FLAG else Paint.ANTI_ALIAS_FLAG,
        )
        if (rose) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                views.setColor(R.id.mark_phrase, "setTextColor", R.color.widget_rose)
            } else {
                views.setTextColor(
                    R.id.mark_phrase,
                    Color.parseColor(if (night) "#E7B2AC" else "#A14B45"),
                )
            }
        }
    }

    private fun tintMark(views: RemoteViews, tagColor: String?, ownerColor: String?, night: Boolean) {
        val tag = tagColor?.let { parseColor(it) }
        val owner = ownerColor?.let { parseColor(it) }
        show(views, R.id.mark_rail, tag != null)
        show(views, R.id.mark_owner, owner != null)
        if (tag != null) tint(views, R.id.mark_rail, "setColorFilter", tag, night)
        if (owner != null) tint(views, R.id.mark_owner, "setColorFilter", owner, night)
    }

    private fun tint(views: RemoteViews, id: Int, method: String, color: Int, night: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            views.setColorInt(id, method, color, WidgetRender.onDark(color))
        } else {
            views.setInt(id, method, if (night) WidgetRender.onDark(color) else color)
        }
    }

    private fun show(views: RemoteViews, id: Int, visible: Boolean) {
        views.setViewVisibility(id, if (visible) View.VISIBLE else View.GONE)
    }

    private fun empty(pin: MarkPin): MarkFace {
        val message = if (pin.kind == "countdown") EMPTY_COUNTDOWN else EMPTY_ANNIVERSARY
        return MarkFace.Empty(message)
    }

    private fun countdownFace(item: MarkCountdown, nowMs: Long): MarkFace {
        val windows = resolved(item)
        if (windows.any { nowMs >= it.start && nowMs < it.end }) return MarkFace.During
        val next = windows.firstOrNull { it.start > nowMs }
        if (next != null) {
            val parts = clockParts(nowMs, next.start)
            if (parts.days >= 1) {
                return MarkFace.CountdownDays(parts.days, item.title, item.tagColor, item.ownerColor)
            }
            return MarkFace.CountdownClock(
                parts.hours,
                parts.minutes,
                item.title,
                item.tagColor,
                item.ownerColor,
            )
        }
        if (item.continues) return MarkFace.Empty(STALE)
        val past = windows.lastOrNull { it.end <= nowMs }
        val sentence = endedSentence(past?.endDate ?: item.fallbackEndDate)
        return if (sentence == null) MarkFace.Empty(EMPTY_COUNTDOWN) else MarkFace.Ended(sentence, item.title)
    }

    private fun anniversaryFace(item: MarkAnniversary, todayKey: String): MarkFace {
        val reading = readAnniversary(item, todayKey)
        if (reading.today || reading.days <= 0) {
            val phrase = if (item.yearly) "今天就是第 ${reading.index ?: 0} 次" else "就是今天"
            return MarkFace.AnniversaryToday(phrase, item.name)
        }
        val title = if (item.yearly) "第 ${reading.index ?: 0} 次 ${item.name}" else item.name
        return MarkFace.AnniversaryCount(reading.days, title)
    }

    private data class AnniversaryReading(val today: Boolean, val days: Int, val index: Int?)
    private data class YearHit(val index: Int, val date: String)
    private data class DateParts(val year: Int, val month: Int, val day: Int)
    private data class ClockParts(val days: Int, val hours: Int, val minutes: Int)
    private data class Resolved(val start: Long, val end: Long, val endDate: String)

    private fun readAnniversary(item: MarkAnniversary, todayKey: String): AnniversaryReading {
        if (!item.yearly) {
            if (item.date == todayKey) return AnniversaryReading(true, 0, null)
            if (item.date < todayKey) return AnniversaryReading(false, daysBetween(item.date, todayKey), null)
            return AnniversaryReading(false, daysBetween(todayKey, item.date), null)
        }
        val next = upcomingYearly(item.date, todayKey)
        val index = next?.index ?: 0
        val date = next?.date ?: item.date
        if (date == todayKey) return AnniversaryReading(true, 0, index)
        return AnniversaryReading(false, max(0, daysBetween(todayKey, date)), index)
    }

    private fun upcomingYearly(startKey: String, todayKey: String): YearHit? {
        for (index in 0 until 400) {
            val date = yearlyOccurrenceDate(startKey, index) ?: return null
            if (date >= todayKey) return YearHit(index, date)
        }
        return null
    }

    private fun yearlyOccurrenceDate(startKey: String, index: Int): String? {
        if (index < 0) return null
        val parts = parts(startKey) ?: return null
        if (parts.month == 2 && parts.day == 29) {
            if (!isLeapYear(parts.year)) return null
            var year = parts.year
            var seen = 0
            while (seen < index) {
                year += 1
                if (isLeapYear(year)) seen += 1
                if (year > parts.year + 800) return null
            }
            return "%04d-02-29".format(year)
        }
        val cal = Calendar.getInstance()
        cal.clear()
        cal.set(parts.year + index, parts.month - 1, parts.day, 0, 0, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return todayKey(cal.timeInMillis)
    }

    private fun isLeapYear(year: Int) = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0

    private fun daysBetween(fromKey: String, toKey: String): Int {
        val from = noon(fromKey) ?: return 0
        val to = noon(toKey) ?: return 0
        return round((to - from) / 86_400_000.0).toInt()
    }

    private fun noon(key: String): Long? {
        val parts = parts(key) ?: return null
        val cal = Calendar.getInstance()
        cal.set(parts.year, parts.month - 1, parts.day, 12, 0, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    private fun parts(key: String): DateParts? {
        val bits = key.split("-")
        if (bits.size != 3) return null
        val year = bits[0].toIntOrNull() ?: return null
        val month = bits[1].toIntOrNull() ?: return null
        val day = bits[2].toIntOrNull() ?: return null
        if (month !in 1..12 || day !in 1..31) return null
        return DateParts(year, month, day)
    }

    private fun clockParts(nowMs: Long, targetMs: Long): ClockParts {
        var rest = max(0L, targetMs - nowMs)
        val days = (rest / DAY_MS).toInt()
        rest -= days * DAY_MS
        val hours = (rest / 3_600_000L).toInt()
        rest -= hours * 3_600_000L
        val minutes = (rest / 60_000L).toInt()
        return ClockParts(days, hours, minutes)
    }

    private fun endedSentence(endKey: String): String? {
        val parts = parts(endKey) ?: return null
        return "结束在 ${parts.year}年${parts.month}月${parts.day}日"
    }

    private fun resolved(item: MarkCountdown): List<Resolved> {
        val out = ArrayList<Resolved>()
        for (window in item.windows) {
            val start = atClock(window.startDate, window.start) ?: continue
            val end = atClock(window.endDate, window.end) ?: continue
            if (end > start) out.add(Resolved(start, end, window.endDate))
        }
        out.sortBy { it.start }
        return out
    }

    private fun atClock(dateKey: String, clock: String): Long? {
        val parts = parts(dateKey) ?: return null
        val hm = clock.split(":")
        if (hm.size < 2) return null
        val hour = hm[0].toIntOrNull() ?: return null
        val minute = hm[1].toIntOrNull() ?: return null
        val cal = Calendar.getInstance()
        cal.set(parts.year, parts.month - 1, parts.day, hour, minute, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    private fun todayKey(ms: Long): String {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ms
        return "%04d-%02d-%02d".format(
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
        )
    }

    private fun nextMidnight(ms: Long): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ms
        cal.set(Calendar.HOUR_OF_DAY, 0)
        cal.set(Calendar.MINUTE, 0)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        cal.add(Calendar.DAY_OF_MONTH, 1)
        return cal.timeInMillis
    }

    private fun nextMinute(ms: Long): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ms
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        if (cal.timeInMillis <= ms) cal.add(Calendar.MINUTE, 1)
        return cal.timeInMillis
    }

    private fun anniversaries(array: JSONArray?): List<MarkAnniversary> {
        if (array == null) return emptyList()
        val out = ArrayList<MarkAnniversary>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val id = item.optString("id")
            val name = item.optString("name")
            val date = item.optString("date")
            if (id.isEmpty() || name.isEmpty() || date.isEmpty()) continue
            out.add(MarkAnniversary(id, name, date, item.optBoolean("yearly")))
        }
        return out
    }

    private fun countdowns(array: JSONArray?): List<MarkCountdown> {
        if (array == null) return emptyList()
        val out = ArrayList<MarkCountdown>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val id = item.optString("id")
            if (id.isEmpty()) continue
            out.add(
                MarkCountdown(
                    id = id,
                    title = item.optString("title"),
                    tagColor = item.optString("tagColor"),
                    ownerColor = item.optString("ownerColor"),
                    continues = item.optBoolean("continues"),
                    fallbackEndDate = item.optString("fallbackEndDate"),
                    windows = windows(item.optJSONArray("windows")),
                ),
            )
        }
        return out
    }

    private fun windows(array: JSONArray?): List<MarkWindow> {
        if (array == null) return emptyList()
        val out = ArrayList<MarkWindow>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            out.add(
                MarkWindow(
                    startDate = item.optString("startDate"),
                    start = item.optString("start"),
                    endDate = item.optString("endDate"),
                    end = item.optString("end"),
                ),
            )
        }
        return out
    }

    private fun parseColor(hex: String): Int? {
        return try {
            Color.parseColor(hex)
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}
