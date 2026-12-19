package io.postfly.uploadkeepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

class UploadKeepAliveService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = buildNotification(
      this,
      intent?.getStringExtra(EXTRA_CHANNEL_NAME) ?: "Uploads",
      intent?.getStringExtra(EXTRA_TITLE) ?: "",
      intent?.getStringExtra(EXTRA_TEXT) ?: "",
      intent?.getIntExtra(EXTRA_PERCENT, 0) ?: 0
    )
    try {
      // A service started with startForegroundService must call this, even when it is about to stop.
      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
      running = true
    } catch (error: Exception) {
      // The system refuses once the daily time allowance for this kind of service is used up.
      stopSelf()
      return START_NOT_STICKY
    }
    if (hideRequested) {
      hideRequested = false
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  // Android 15 limits this kind of service to six hours a day and requires it to stop when told.
  override fun onTimeout(startId: Int, fgsType: Int) {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  // The user swiped the app away: its uploads stop with it, so the notification must not stay.
  override fun onTaskRemoved(rootIntent: Intent?) {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  companion object {
    private const val CHANNEL_ID = "uploads"
    private const val NOTIFICATION_ID = 4201
    private const val EXTRA_CHANNEL_NAME = "channelName"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_TEXT = "text"
    private const val EXTRA_PERCENT = "percent"

    @Volatile
    private var running = false

    // Set when hide arrives before the service has had its start delivered.
    @Volatile
    private var hideRequested = false

    fun show(context: Context, channelName: String, title: String, text: String, percent: Int): Boolean {
      hideRequested = false
      if (running) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(context, channelName, title, text, percent))
        return true
      }
      val intent = Intent(context, UploadKeepAliveService::class.java)
        .putExtra(EXTRA_CHANNEL_NAME, channelName)
        .putExtra(EXTRA_TITLE, title)
        .putExtra(EXTRA_TEXT, text)
        .putExtra(EXTRA_PERCENT, percent)
      return try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (error: Exception) {
        // Starting from the background is not allowed (Android 12+). Uploads go on without the service.
        false
      }
    }

    fun hide(context: Context) {
      if (running) {
        context.stopService(Intent(context, UploadKeepAliveService::class.java))
      } else {
        hideRequested = true
      }
    }

    private fun buildNotification(
      context: Context,
      channelName: String,
      title: String,
      text: String,
      percent: Int
    ): Notification {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // Low importance: shown in the drawer and status bar, no sound.
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, channelName, NotificationManager.IMPORTANCE_LOW)
        )
      }
      val builder = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_sys_upload)
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setProgress(100, percent.coerceIn(0, 100), false)
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
        builder.setContentIntent(
          PendingIntent.getActivity(
            context,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
          )
        )
      }
      return builder.build()
    }
  }
}
