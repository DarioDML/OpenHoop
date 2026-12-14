package app.openhoop.phonebuzz

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.content.Context
import android.os.Build
import android.os.SystemClock
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

private val SERVICE = UUID.fromString("fd4b0001-cce1-4033-93ce-002d5875f58a")
private val TO_BAND = UUID.fromString("fd4b0002-cce1-4033-93ce-002d5875f58a")
private val REPLIES = UUID.fromString("fd4b0003-cce1-4033-93ce-002d5875f58a")
private val EVENTS = UUID.fromString("fd4b0004-cce1-4033-93ce-002d5875f58a")
private val NOTIFY_SWITCH = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
private const val WANTED_MTU = 247
private const val WRITE_HEADER = 3
private const val STEP_MS = 5_000L
private const val RETRY_PAUSE_MS = 300L

/**
 * A second client on the link OpenHoop's own Bluetooth code may be using at the same time, so it never switches
 * notifications off: that would switch them off for the app as well.
 */
@SuppressLint("MissingPermission")
internal class GattBandLink(private val context: Context, private val address: String) : BandLink {
  private val steps = ArrayBlockingQueue<Boolean>(8)
  private val messages = LinkedBlockingQueue<ByteArray>()
  private var gatt: BluetoothGatt? = null
  private var toBand: BluetoothGattCharacteristic? = null

  @Volatile
  private var connected = false

  @Volatile
  private var mtu = 0

  private val callback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
      connected = status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED
      steps.offer(connected)
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
      if (status == BluetoothGatt.GATT_SUCCESS) this@GattBandLink.mtu = mtu
      steps.offer(status == BluetoothGatt.GATT_SUCCESS)
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      steps.offer(status == BluetoothGatt.GATT_SUCCESS)
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      steps.offer(status == BluetoothGatt.GATT_SUCCESS)
    }

    override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      steps.offer(status == BluetoothGatt.GATT_SUCCESS)
    }

    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
      messages.offer(value.copyOf())
    }

    @Deprecated("Android 12 and older only call this one")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      @Suppress("DEPRECATION")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) characteristic.value?.let { messages.offer(it.copyOf()) }
    }
  }

  override fun open(timeoutMs: Long): Boolean {
    val deadline = SystemClock.elapsedRealtime() + timeoutMs
    return try {
      val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
      if (adapter == null || !adapter.isEnabled) return false
      val device = adapter.getRemoteDevice(address)
      if (device.bondState != BluetoothDevice.BOND_BONDED) return false
      while (!connect(device, deadline)) {
        close()
        if (SystemClock.elapsedRealtime() + RETRY_PAUSE_MS >= deadline) return false
        Thread.sleep(RETRY_PAUSE_MS)
      }
      prepare()
    } catch (error: SecurityException) {
      false
    }
  }

  private fun connect(device: BluetoothDevice, deadline: Long): Boolean {
    steps.clear()
    @Suppress("DEPRECATION")
    gatt = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE) ?: return false
    return steps.poll((deadline - SystemClock.elapsedRealtime()).coerceAtLeast(1), TimeUnit.MILLISECONDS) == true
  }

  private fun prepare(): Boolean {
    val gatt = gatt ?: return false
    if (!step { gatt.discoverServices() }) return false
    val service = gatt.getService(SERVICE) ?: return false
    toBand = service.getCharacteristic(TO_BAND) ?: return false
    if (!step { gatt.requestMtu(WANTED_MTU) }) return false
    return listOf(REPLIES, EVENTS).all { listenTo(gatt, service.getCharacteristic(it)) }
  }

  private fun listenTo(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic?): Boolean {
    val switch = characteristic?.getDescriptor(NOTIFY_SWITCH) ?: return false
    if (!gatt.setCharacteristicNotification(characteristic, true)) return false
    val on = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
    return step {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        gatt.writeDescriptor(switch, on) == BluetoothStatusCodes.SUCCESS
      } else {
        @Suppress("DEPRECATION")
        switch.setValue(on) && gatt.writeDescriptor(switch)
      }
    }
  }

  private fun step(start: () -> Boolean): Boolean {
    steps.clear()
    return connected && start() && steps.poll(STEP_MS, TimeUnit.MILLISECONDS) == true && connected
  }

  override fun write(frame: ByteArray): Boolean {
    val gatt = gatt ?: return false
    val target = toBand ?: return false
    if (frame.size > mtu - WRITE_HEADER) return false
    val type = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
    return try {
      step {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          gatt.writeCharacteristic(target, frame, type) == BluetoothStatusCodes.SUCCESS
        } else {
          target.writeType = type
          @Suppress("DEPRECATION")
          target.setValue(frame) && gatt.writeCharacteristic(target)
        }
      }
    } catch (error: SecurityException) {
      false
    }
  }

  override fun next(timeoutMs: Long): ByteArray? = messages.poll(timeoutMs, TimeUnit.MILLISECONDS)

  override fun close() {
    val open = gatt ?: return
    gatt = null
    toBand = null
    connected = false
    try {
      open.disconnect()
      open.close()
    } catch (error: SecurityException) {
      // Bluetooth access was taken away while connected; the system closes the link itself.
    }
  }
}
