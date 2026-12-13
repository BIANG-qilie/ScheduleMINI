package com.desktop.schedule

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.os.SystemClock
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import java.security.SecureRandom
import java.util.UUID

/** 页面用来认出「这是念念笔记的靠近广播」。载荷里只有短标识，没有邀请码。 */
private val NEAR_SERVICE_UUID: UUID =
    UUID.fromString("c2a6e1b4-7d3f-4a1e-9c58-6e69616e6e31")

private val NEAR_SERVICE_PARCEL = ParcelUuid(NEAR_SERVICE_UUID)

/** 短标识 4 字节 + 本机随机数 4 字节，用来丢掉自己的回波。 */
private const val NEAR_PAYLOAD_BYTES = 8
private const val NEAR_TOKEN_BYTES = 4
private const val NEAR_FRESH_MS = 2_500L

internal const val NEAR_PERMISSION_REQUEST = 4419

/** 八位十六进制。邀请码本身到不了这里。 */
internal fun parseNearToken(hex: String): ByteArray? {
    val clean = hex.trim().lowercase()
    if (clean.length != NEAR_TOKEN_BYTES * 2) return null
    if (clean.any { it !in '0'..'9' && it !in 'a'..'f' }) return null
    return ByteArray(NEAR_TOKEN_BYTES) { index ->
        clean.substring(index * 2, index * 2 + 2).toInt(16).toByte()
    }
}

/**
 * 前台时同时广播和扫描。退到后台就停，不保证还能发现靠近。
 * 网页只看到蓝牙是否可用，以及对方短标识的最近一次信号强度。
 */
class NearBridge(private val activity: MainActivity) {
    private val random = SecureRandom()
    private var wanted = false
    private var foreground = false
    private var askedPermission = false
    private var radioOn = false
    private var receiverOn = false
    private var ourToken: ByteArray? = null
    private var ourNonce: ByteArray? = null
    @Volatile private var lastRssi: Int = 127
    @Volatile private var lastSeenAt: Long = 0L

    private val advertiseCallback = object : AdvertiseCallback() {
        override fun onStartFailure(errorCode: Int) {
            activity.runOnUiThread { stopRadio() }
        }
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            note(result)
        }

        override fun onBatchScanResults(results: MutableList<ScanResult>) {
            results.forEach(::note)
        }

        override fun onScanFailed(errorCode: Int) {
            activity.runOnUiThread { stopRadio() }
        }
    }

    private val bluetoothReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != BluetoothAdapter.ACTION_STATE_CHANGED) return
            val state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
            if (state == BluetoothAdapter.STATE_ON) ensureRadio()
            if (state == BluetoothAdapter.STATE_OFF || state == BluetoothAdapter.STATE_TURNING_OFF) {
                clearSighting()
                stopRadio()
            }
        }
    }

    fun onHostResume() {
        foreground = true
        if (!wanted) return
        stopRadio()
        ensureRadio()
    }

    fun onHostPause() {
        foreground = false
        stopRadio()
    }

    fun onHostDestroy() {
        wanted = false
        foreground = false
        stopRadio()
        unregisterBluetooth()
    }

    fun onPermissionResult() {
        if (hasPermission()) ensureRadio()
    }

    @JavascriptInterface
    fun start(tokenHex: String) {
        activity.runOnUiThread { begin(tokenHex) }
    }

    @JavascriptInterface
    fun stop() {
        activity.runOnUiThread { end() }
    }

    @JavascriptInterface
    fun snapshot(): String {
        return try {
            val on = bluetoothOn()
            val rssi = freshRssi()
            if (rssi == null) """{"bluetooth":$on,"rssi":null}""" else """{"bluetooth":$on,"rssi":$rssi}"""
        } catch (_: SecurityException) {
            """{"bluetooth":false,"rssi":null}"""
        }
    }

    private fun begin(tokenHex: String) {
        val token = parseNearToken(tokenHex) ?: return
        val same = ourToken?.contentEquals(token) == true
        ourToken = token
        if (!same || ourNonce == null) {
            ourNonce = ByteArray(NEAR_TOKEN_BYTES).also { random.nextBytes(it) }
            clearSighting()
        }
        wanted = true
        registerBluetooth()
        ensureRadio()
    }

    private fun end() {
        wanted = false
        ourToken = null
        ourNonce = null
        clearSighting()
        stopRadio()
        unregisterBluetooth()
    }

    private fun ensureRadio() {
        if (!wanted || !foreground) return
        val missing = missingPermissions()
        if (missing.isNotEmpty()) {
            if (!askedPermission && !activity.isFinishing) {
                askedPermission = true
                activity.requestPermissions(missing, NEAR_PERMISSION_REQUEST)
            }
            return
        }
        if (!adapterEnabled()) {
            stopRadio()
            return
        }
        startRadio()
    }

    @SuppressLint("MissingPermission", "NewApi")
    private fun startRadio() {
        if (radioOn) return
        val adapter = adapter() ?: return
        if (!adapter.isEnabled) return
        val advertiser = adapter.bluetoothLeAdvertiser ?: return
        val scanner = adapter.bluetoothLeScanner ?: return
        val token = ourToken ?: return
        val nonce = ourNonce ?: return
        try {
            val settings = AdvertiseSettings.Builder()
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
                .setConnectable(false)
                .apply {
                    if (Build.VERSION.SDK_INT >= 26) setLegacy(true)
                }
                .build()
            val data = AdvertiseData.Builder()
                .setIncludeDeviceName(false)
                .setIncludeTxPowerLevel(false)
                .addServiceData(NEAR_SERVICE_PARCEL, token + nonce)
                .build()
            advertiser.startAdvertising(settings, data, advertiseCallback)
            val filters = listOf(
                ScanFilter.Builder().setServiceData(NEAR_SERVICE_PARCEL, null).build(),
            )
            val scanSettings = ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .build()
            scanner.startScan(filters, scanSettings, scanCallback)
            radioOn = true
        } catch (_: Exception) {
            stopRadio()
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopRadio() {
        val adapter = adapter()
        if (adapter != null) {
            try {
                adapter.bluetoothLeAdvertiser?.stopAdvertising(advertiseCallback)
            } catch (_: Exception) {
            }
            try {
                adapter.bluetoothLeScanner?.stopScan(scanCallback)
            } catch (_: Exception) {
            }
        }
        radioOn = false
    }

    private fun note(result: ScanResult) {
        val record = result.scanRecord ?: return
        val data = record.getServiceData(NEAR_SERVICE_PARCEL) ?: return
        if (data.size < NEAR_PAYLOAD_BYTES) return
        val token = ourToken ?: return
        val nonce = ourNonce ?: return
        if (!data.copyOfRange(0, NEAR_TOKEN_BYTES).contentEquals(token)) return
        if (data.copyOfRange(NEAR_TOKEN_BYTES, NEAR_PAYLOAD_BYTES).contentEquals(nonce)) return
        val rssi = result.rssi
        if (rssi >= 0) return
        lastRssi = rssi
        lastSeenAt = SystemClock.elapsedRealtime()
    }

    private fun freshRssi(): Int? {
        val seen = lastSeenAt
        if (seen == 0L) return null
        if (SystemClock.elapsedRealtime() - seen > NEAR_FRESH_MS) return null
        val rssi = lastRssi
        if (rssi >= 0) return null
        return rssi
    }

    private fun clearSighting() {
        lastRssi = 127
        lastSeenAt = 0L
    }

    private fun bluetoothOn(): Boolean = hasPermission() && adapterEnabled()

    @SuppressLint("MissingPermission")
    private fun adapterEnabled(): Boolean {
        val adapter = adapter() ?: return false
        return try {
            adapter.isEnabled
        } catch (_: SecurityException) {
            false
        }
    }

    private fun adapter(): BluetoothAdapter? {
        val manager = activity.getSystemService(BluetoothManager::class.java) ?: return null
        return manager.adapter
    }

    private fun hasPermission(): Boolean = missingPermissions().isEmpty()

    private fun missingPermissions(): Array<String> {
        val needed = if (Build.VERSION.SDK_INT >= 31) {
            arrayOf(
                android.Manifest.permission.BLUETOOTH_SCAN,
                android.Manifest.permission.BLUETOOTH_ADVERTISE,
                android.Manifest.permission.BLUETOOTH_CONNECT,
            )
        } else {
            arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION)
        }
        return needed.filter { permission ->
            ContextCompat.checkSelfPermission(activity, permission) != PackageManager.PERMISSION_GRANTED
        }.toTypedArray()
    }

    private fun registerBluetooth() {
        if (receiverOn) return
        val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) {
            activity.registerReceiver(bluetoothReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            activity.registerReceiver(bluetoothReceiver, filter)
        }
        receiverOn = true
    }

    private fun unregisterBluetooth() {
        if (!receiverOn) return
        try {
            activity.unregisterReceiver(bluetoothReceiver)
        } catch (_: IllegalArgumentException) {
        }
        receiverOn = false
    }
}
