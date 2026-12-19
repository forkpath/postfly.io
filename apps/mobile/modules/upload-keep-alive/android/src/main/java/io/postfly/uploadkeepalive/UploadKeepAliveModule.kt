package io.postfly.uploadkeepalive

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Keeps the app's process alive while files upload, by showing an ongoing notification
 * from a foreground service. The uploads themselves run in the app's own code.
 */
class UploadKeepAliveModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("UploadKeepAlive")

    // Starts the service, or updates its notification when it already runs.
    // Returns false when the system refused to start it (app not in the foreground).
    Function("show") { channelName: String, title: String, text: String, percent: Int ->
      UploadKeepAliveService.show(context, channelName, title, text, percent)
    }

    Function("hide") {
      UploadKeepAliveService.hide(context)
    }
  }
}
