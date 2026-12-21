package app.vesti.data

import org.jsoup.Jsoup

object Text {
    private val CYR = mapOf(
        'А' to "A", 'Б' to "B", 'В' to "V", 'Г' to "G", 'Д' to "D", 'Ђ' to "Đ", 'Е' to "E", 'Ж' to "Ž", 'З' to "Z",
        'И' to "I", 'Ј' to "J", 'К' to "K", 'Л' to "L", 'Љ' to "Lj", 'М' to "M", 'Н' to "N", 'Њ' to "Nj", 'О' to "O",
        'П' to "P", 'Р' to "R", 'С' to "S", 'Т' to "T", 'Ћ' to "Ć", 'У' to "U", 'Ф' to "F", 'Х' to "H", 'Ц' to "C",
        'Ч' to "Č", 'Џ' to "Dž", 'Ш' to "Š",
        'а' to "a", 'б' to "b", 'в' to "v", 'г' to "g", 'д' to "d", 'ђ' to "đ", 'е' to "e", 'ж' to "ž", 'з' to "z",
        'и' to "i", 'ј' to "j", 'к' to "k", 'л' to "l", 'љ' to "lj", 'м' to "m", 'н' to "n", 'њ' to "nj", 'о' to "o",
        'п' to "p", 'р' to "r", 'с' to "s", 'т' to "t", 'ћ' to "ć", 'у' to "u", 'ф' to "f", 'х' to "h", 'ц' to "c",
        'ч' to "č", 'џ' to "dž", 'ш' to "š",
    )

    /** Cyrillic to Latin, as the app shows it by default. */
    fun lat(s: String): String {
        if (s.none { it in CYR }) return s
        val b = StringBuilder(s.length + 8)
        for (ch in s) b.append(CYR[ch] ?: ch)
        return b.toString()
    }

    /** Readable paragraphs from the article HTML (the site's sanitised reader HTML). */
    fun paragraphs(html: String): List<String> =
        Jsoup.parse(html).select("p, h2, h3, h4, li, blockquote")
            .filter { el -> el.parents().none { it.tagName() in setOf("li", "blockquote") } }
            .map { it.text().trim() }
            .filter { it.length > 1 }

    fun ago(timeMs: Long, now: Long = System.currentTimeMillis()): String {
        val min = ((now - timeMs) / 60_000).coerceAtLeast(0)
        return when {
            min < 1 -> "upravo"
            min < 60 -> "pre $min min"
            min < 24 * 60 -> "pre ${min / 60} h"
            else -> "pre ${min / (24 * 60)} d"
        }
    }

    /** Splits text for the speech engine (it has an input limit of a few thousand characters). */
    fun chunks(text: String, max: Int = 3000): List<String> {
        if (text.length <= max) return listOf(text)
        val out = mutableListOf<String>()
        val cur = StringBuilder()
        for (sentence in text.split(Regex("(?<=[.!?…])\\s+"))) {
            if (cur.length + sentence.length + 1 > max && cur.isNotEmpty()) {
                out += cur.toString()
                cur.clear()
            }
            if (sentence.length > max) {
                sentence.chunked(max).forEach { out += it }
            } else {
                if (cur.isNotEmpty()) cur.append(' ')
                cur.append(sentence)
            }
        }
        if (cur.isNotEmpty()) out += cur.toString()
        return out
    }
}
