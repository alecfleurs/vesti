package app.vesti.play

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream

/** Vector artwork turned into PNG bytes: the car screen can't read vector resources. */
object Art {
    private val cache = HashMap<Int, ByteArray>()

    fun png(ctx: Context, res: Int, size: Int = 320): ByteArray = synchronized(cache) {
        cache.getOrPut(res) {
            val d = ContextCompat.getDrawable(ctx, res)!!
            val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            d.setBounds(0, 0, size, size)
            d.draw(Canvas(bmp))
            ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        }
    }
}
