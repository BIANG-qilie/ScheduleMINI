package com.desktop.schedule.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class MarkWidgetConfigureActivity : AppCompatActivity() {
    private var widgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID
    private var selected: String? = null
    private val radios = ArrayList<RadioButton>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(Activity.RESULT_CANCELED)
        widgetId = intent?.extras?.getInt(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        setContentView(R.layout.activity_mark_config)
        val list = findViewById<LinearLayout>(R.id.pin_list)
        val save = findViewById<Button>(R.id.pin_save)
        val stored = MarkPins.get(this, widgetId)
        selected = savedInstanceState?.getString(STATE_PIN)
            ?: stored?.let { "${it.kind}\t${it.id}" }
        if (MarkPins.has(this, widgetId)) save.setText(R.string.widget_mark_done)

        val snapshot = MarkFiles.read(this)?.let { MarkWidgetRender.parse(it) }
        val now = System.currentTimeMillis()
        val anniversaries = snapshot?.anniversaries.orEmpty()
        val countdowns = snapshot?.countdowns.orEmpty()
        addSection(list, getString(R.string.widget_mark_section_anniversary))
        if (anniversaries.isEmpty()) {
            addNote(list, MarkWidgetRender.EMPTY_ANNIVERSARY)
        } else {
            for (item in anniversaries) {
                addChoice(list, MarkWidgetRender.choiceLabel(item, now), "anniversary\t${item.id}")
            }
        }
        addSection(list, getString(R.string.widget_mark_section_countdown))
        if (countdowns.isEmpty()) {
            addNote(list, MarkWidgetRender.EMPTY_COUNTDOWN)
        } else {
            for (item in countdowns) {
                val title = item.title.ifEmpty { item.id }
                addChoice(list, title, "countdown\t${item.id}")
            }
        }
        val current = selected
        if (current != null) {
            radios.firstOrNull { it.tag == current }?.isChecked = true
            save.isEnabled = radios.any { it.isChecked }
        }

        save.setOnClickListener {
            val value = selected ?: return@setOnClickListener
            val cut = value.indexOf('\t')
            if (cut <= 0) return@setOnClickListener
            val pin = MarkPin(value.substring(0, cut), value.substring(cut + 1))
            MarkPins.set(this, widgetId, pin)
            val manager = AppWidgetManager.getInstance(this)
            MarkWidgetUpdater.update(this, manager, intArrayOf(widgetId))
            setResult(
                Activity.RESULT_OK,
                Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId),
            )
            finish()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_PIN, selected)
    }

    private fun addSection(list: LinearLayout, title: String) {
        val label = TextView(this)
        label.text = title
        label.textSize = 13f
        label.setTextColor(Color.parseColor("#6F6458"))
        val pad = dp(8)
        label.setPadding(0, pad * 2, 0, pad / 2)
        list.addView(label)
    }

    private fun addNote(list: LinearLayout, text: String) {
        val note = TextView(this)
        note.text = text
        note.textSize = 18f
        note.typeface = Typeface.SERIF
        note.setTextColor(Color.parseColor("#1C1612"))
        note.setPadding(0, dp(4), 0, dp(8))
        list.addView(note)
    }

    private fun addChoice(list: LinearLayout, title: String, value: String) {
        val radio = RadioButton(this)
        radio.text = title
        radio.textSize = 18f
        radio.setTextColor(Color.parseColor("#1C1612"))
        radio.tag = value
        val pad = dp(8)
        radio.setPadding(pad, pad, pad, pad)
        radio.setOnClickListener {
            selected = value
            for (other in radios) other.isChecked = other === radio
            findViewById<Button>(R.id.pin_save).isEnabled = true
        }
        radios.add(radio)
        list.addView(radio)
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }

    companion object {
        private const val STATE_PIN = "pin"
    }
}
