package com.desktop.schedule.widget

import android.app.AlarmManager
import android.content.Intent
import android.widget.TextView
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlarmManager
import java.io.File
import java.util.Calendar
import java.util.TimeZone

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MarkWidgetRenderTest {
    private val context = RuntimeEnvironment.getApplication()
    private val originalZone = TimeZone.getDefault()

    @Before
    fun setUp() {
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Shanghai"))
        ShadowAlarmManager.setCanScheduleExactAlarms(true)
    }

    @After
    fun tearDown() {
        MarkWidgetUpdater.clock = { System.currentTimeMillis() }
        TimeZone.setDefault(originalZone)
    }

    @Test
    fun homeSnapshotParserIgnoresExtraMarkFields() {
        val now = at(2026, Calendar.NOVEMBER, 4, 9, 30)
        val home = """
            {"version":1,"untilMs":${now + 86_400_000L},"selfName":"我","partnerName":"对方",
            "selfColor":"#0f766e","partnerColor":"#a21caf",
            "self":[{"startMs":${now - 60_000L},"endMs":${now + 60_000L},"startDate":"2026-11-04","sortKey":"09:00","title":"晨读","time":"09:00–10:00","tag":"学习","tagColor":"#3d7ea6"}],
            "partner":[],
            "anniversaries":[{"id":"wed","name":"结婚纪念日","date":"2018-11-04","yearly":true}],
            "countdowns":[]}
        """.trimIndent()
        val snapshot = WidgetRender.parse(home)
        assertEquals("晨读", WidgetRender.render(snapshot, "self", now).lanes[0].headline)
        assertEquals("wed", MarkWidgetRender.parse(home)?.anniversaries?.first()?.id)
    }

    @Test
    fun anniversaryTodayDoesNotShowZeroAndRollsAtMidnight() {
        val snapshot = MarkWidgetRender.parse(
            """
            {"version":1,"untilMs":1,"anniversaries":[
              {"id":"night","name":"见面","date":"2026-11-04","yearly":false},
              {"id":"wed","name":"结婚纪念日","date":"2018-11-04","yearly":true}
            ],"countdowns":[]}
            """.trimIndent(),
        )
        val today = at(2026, Calendar.NOVEMBER, 4, 23, 50)
        val pin = MarkPin("anniversary", "night")
        val face = MarkWidgetRender.render(snapshot, pin, today)
        assertTrue(face is MarkFace.AnniversaryToday)
        assertEquals("就是今天", (face as MarkFace.AnniversaryToday).phrase)
        assertEquals("就是今天 见面", MarkWidgetRender.reading(face))
        assertTrue(!MarkWidgetRender.reading(face).contains("0"))

        val boundary = MarkWidgetRender.nextBoundary(snapshot, listOf(pin), today)
        assertEquals(at(2026, Calendar.NOVEMBER, 5, 0, 0), boundary)
        val next = MarkWidgetRender.render(snapshot, pin, boundary!! + WidgetAlarms.BOUNDARY_SLACK_MS)
        assertEquals(MarkFace.AnniversaryCount(1, "见面"), next)

        val yearly = MarkWidgetRender.render(snapshot, MarkPin("anniversary", "wed"), today)
        assertEquals(MarkFace.AnniversaryToday("今天就是第 8 次", "结婚纪念日"), yearly)
        val ahead = MarkWidgetRender.render(snapshot, MarkPin("anniversary", "wed"), at(2026, Calendar.MAY, 10, 12, 0))
        assertTrue(ahead is MarkFace.AnniversaryCount)
        val count = ahead as MarkFace.AnniversaryCount
        assertEquals("第 8 次 结婚纪念日", count.title)
        assertTrue(count.days > 0)
    }

    @Test
    fun countdownStatesStayApartAndSkipSeconds() {
        val during = at(2026, Calendar.NOVEMBER, 2, 9, 30)
        val snapshot = MarkWidgetRender.parse(
            """
            {"version":1,"untilMs":${during + 400L * 86_400_000L},"anniversaries":[],"countdowns":[{
              "id":"week","title":"晨读","tagColor":"#3d7ea6","ownerColor":"#0f766e","continues":true,
              "fallbackEndDate":"2026-11-02",
              "windows":[
                {"startDate":"2026-11-02","start":"09:00","endDate":"2026-11-02","end":"10:00"},
                {"startDate":"2026-11-09","start":"09:00","endDate":"2026-11-09","end":"10:00"}
              ]
            }]}
            """.trimIndent(),
        )
        val pin = MarkPin("countdown", "week")
        assertEquals(MarkFace.During, MarkWidgetRender.render(snapshot, pin, during))
        assertEquals(at(2026, Calendar.NOVEMBER, 2, 10, 0), MarkWidgetRender.nextBoundary(snapshot, listOf(pin), during))
        val after = MarkWidgetRender.render(
            snapshot,
            pin,
            at(2026, Calendar.NOVEMBER, 2, 10, 0) + WidgetAlarms.BOUNDARY_SLACK_MS,
        )
        assertTrue(after is MarkFace.CountdownDays)
        assertEquals("晨读", (after as MarkFace.CountdownDays).title)
        assertTrue(MarkWidgetRender.reading(after).contains("天"))
        assertTrue(!MarkWidgetRender.reading(after).contains("秒"))
        assertTrue(!MarkWidgetRender.reading(after).contains("进行中"))

        val soon = at(2026, Calendar.NOVEMBER, 9, 6, 48)
        val clock = MarkWidgetRender.render(snapshot, pin, soon)
        assertTrue(clock is MarkFace.CountdownClock)
        assertEquals(2, (clock as MarkFace.CountdownClock).hours)
        assertEquals(12, clock.minutes)
        assertTrue(!MarkWidgetRender.reading(clock).contains("秒"))
        val minute = MarkWidgetRender.nextBoundary(snapshot, listOf(pin), soon)
        assertEquals(at(2026, Calendar.NOVEMBER, 9, 6, 49), minute)

        val ended = MarkWidgetRender.parse(
            """
            {"version":1,"untilMs":1,"anniversaries":[],"countdowns":[{
              "id":"once","title":"夜班工作","tagColor":"#1f8a78","ownerColor":"#0f766e","continues":false,
              "fallbackEndDate":"2026-03-01",
              "windows":[{"startDate":"2026-03-01","start":"09:00","endDate":"2026-03-01","end":"12:00"}]
            }]}
            """.trimIndent(),
        )
        val done = MarkWidgetRender.render(ended, MarkPin("countdown", "once"), at(2026, Calendar.MARCH, 2, 8, 0))
        assertEquals(MarkFace.Ended("结束在 2026年3月1日", "夜班工作"), done)
        assertNull(MarkWidgetRender.nextBoundary(ended, listOf(MarkPin("countdown", "once")), at(2026, Calendar.MARCH, 2, 8, 0)))
    }

    @Test
    fun emptyCopyFillsWhenThePinIsMissing() {
        val snapshot = MarkWidgetRender.parse("""{"version":1,"untilMs":1,"anniversaries":[],"countdowns":[]}""")
        assertEquals(
            MarkFace.Empty(MarkWidgetRender.EMPTY_ANNIVERSARY),
            MarkWidgetRender.render(snapshot, MarkPin("anniversary", "gone"), at(2026, Calendar.NOVEMBER, 4, 8, 0)),
        )
        assertEquals(
            MarkFace.Empty(MarkWidgetRender.EMPTY_COUNTDOWN),
            MarkWidgetRender.render(null, MarkPin("countdown", "gone"), at(2026, Calendar.NOVEMBER, 4, 8, 0)),
        )
        assertNull(MarkWidgetRender.parse("""{"version":1,"untilMs":1,"self":[],"partner":[]}"""))
    }

    @Test
    fun boundaryAlarmIsRtcAndSeparateFromTheHomeWidget() {
        val now = at(2026, Calendar.NOVEMBER, 4, 23, 50)
        File(context.dataDir, MarkFiles.FILE_NAME).writeText(
            """
            {"version":1,"untilMs":${now + 86_400_000L},"anniversaries":[
              {"id":"night","name":"见面","date":"2026-11-04","yearly":false}
            ],"countdowns":[]}
            """.trimIndent(),
        )
        MarkWidgetUpdater.clock = { now }
        val ids = shadowOf(android.appwidget.AppWidgetManager.getInstance(context))
            .createWidgets(MarkWidgetProvider::class.java, R.layout.widget_mark, 1)
        MarkPins.set(context, ids[0], MarkPin("anniversary", "night"))
        MarkWidgetUpdater.requestUpdate(context)
        assertEquals("就是今天", text(ids[0], R.id.mark_phrase))

        val alarm = boundaryAlarm()
        assertEquals(at(2026, Calendar.NOVEMBER, 5, 0, 0) + WidgetAlarms.BOUNDARY_SLACK_MS, alarm.triggerAtMs)
        assertEquals(AlarmManager.RTC, alarm.type)
        assertEquals(0L, alarm.windowLengthMs)
        assertEquals(MarkWidgetProvider.ACTION_BOUNDARY, shadowOf(alarm.operation).savedIntent.action)

        MarkWidgetUpdater.clock = { at(2026, Calendar.NOVEMBER, 5, 0, 0) + WidgetAlarms.BOUNDARY_SLACK_MS }
        MarkWidgetProvider().onReceive(
            context,
            Intent(context, MarkWidgetProvider::class.java).setAction(MarkWidgetProvider.ACTION_BOUNDARY),
        )
        assertEquals("1", text(ids[0], R.id.mark_number))
        assertEquals("见面", text(ids[0], R.id.mark_title))
    }

    @Test
    fun withoutExactPermissionTheMidnightBoundaryUsesAOneMinuteWindow() {
        ShadowAlarmManager.setCanScheduleExactAlarms(false)
        val now = at(2026, Calendar.NOVEMBER, 4, 23, 50)
        File(context.dataDir, MarkFiles.FILE_NAME).writeText(
            """
            {"version":1,"untilMs":${now + 86_400_000L},"anniversaries":[
              {"id":"night","name":"见面","date":"2026-11-04","yearly":false}
            ],"countdowns":[]}
            """.trimIndent(),
        )
        MarkWidgetUpdater.clock = { now }
        val ids = shadowOf(android.appwidget.AppWidgetManager.getInstance(context))
            .createWidgets(MarkWidgetProvider::class.java, R.layout.widget_mark, 1)
        MarkPins.set(context, ids[0], MarkPin("anniversary", "night"))
        MarkWidgetUpdater.requestUpdate(context)
        assertEquals(60_000L, boundaryAlarm().windowLengthMs)
    }

    private fun text(id: Int, viewId: Int): String {
        val view = shadowOf(android.appwidget.AppWidgetManager.getInstance(context)).getViewFor(id)
        return view.findViewById<TextView>(viewId).text.toString()
    }

    private fun boundaryAlarm(): ShadowAlarmManager.ScheduledAlarm {
        val am = context.getSystemService(AlarmManager::class.java)
        val alarm = shadowOf(am).scheduledAlarms.lastOrNull {
            shadowOf(it.operation).savedIntent.action == MarkWidgetProvider.ACTION_BOUNDARY
        }
        assertNotNull(alarm)
        return alarm!!
    }

    private fun at(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long {
        return Calendar.getInstance().apply {
            set(year, month, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }
}
