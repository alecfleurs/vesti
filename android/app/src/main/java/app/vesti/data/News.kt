package app.vesti.data

import org.json.JSONArray
import org.json.JSONObject

/** The decrypted index.bin: items, same-story clusters and Pregled dana (see scripts/build.mjs). */
class News(
    val generated: Long,
    val sources: Map<String, String>,
    val items: Map<String, Item>,
    val clusters: List<Cluster>,
    val brief: List<Pair<String, String>>,
    private val optional: Set<String>,
) {
    data class Item(val id: String, val s: String, val t: String, val p: Long, val l: String, val c: String, val x: Boolean, val w: Int)
    data class Cluster(val id: String, val r: String, val it: List<String>, val n: Int, val f: Long, val l: Long, val th: String?)

    /** What a list row and the article screen show. */
    data class Story(val clusterId: String, val itemId: String, val title: String, val source: String, val outlets: Int, val time: Long, val summary: String) {
        val line get() = (if (outlets > 1) "$source +${outlets - 1}" else source) + " · " + Text.ago(time)
    }

    private val byId = clusters.associateBy { it.id }

    private fun story(c: Cluster, summary: String = ""): Story? {
        val rep = items[c.r] ?: return null
        // Like the web app: if the representative is much older than the latest report, show the newest one.
        val newest = c.it.mapNotNull { items[it] }.maxByOrNull { it.p } ?: rep
        val item = if (newest.p - rep.p > 12 * 3600_000L) newest else rep
        return Story(c.id, item.id, Text.lat(item.t), sources[item.s] ?: item.s, c.n, c.l, Text.lat(summary.ifBlank { item.l }))
    }

    /** Pregled dana: the 20 most important stories of the last 24 h, ranked by the server. */
    fun briefStories(): List<Story> = brief.mapNotNull { (cid, s) -> byId[cid]?.let { story(it, s) } }

    /** Najnovije: stories by first report, without the optional categories (fun, promo). */
    fun latest(limit: Int = 40): List<Story> {
        val seenThreads = HashSet<String>()
        return clusters.asSequence()
            .filter { c -> items[c.r]?.c !in optional }
            .sortedByDescending { it.f }
            .filter { c -> c.th == null || seenThreads.add(c.th) }
            .mapNotNull { story(it) }
            .take(limit)
            .toList()
    }

    fun storyOf(clusterId: String): Story? = byId[clusterId]?.let { c -> story(c, brief.firstOrNull { it.first == clusterId }?.second ?: "") }

    companion object {
        private fun JSONArray.strings() = (0 until length()).map { getString(it) }

        fun parse(j: JSONObject): News {
            val src = j.getJSONArray("sources").let { a -> (0 until a.length()).associate { a.getJSONObject(it).let { s -> s.getString("id") to s.optString("name") } } }
            val itemsJ = j.getJSONObject("items")
            val items = HashMap<String, Item>(itemsJ.length())
            for (id in itemsJ.keys()) {
                val o = itemsJ.getJSONObject(id)
                items[id] = Item(id, o.optString("s"), o.optString("t"), o.optLong("p"), o.optString("l"), o.optString("c"), o.optInt("x") == 1, o.optInt("w"))
            }
            val cl = j.getJSONArray("clusters").let { a ->
                (0 until a.length()).map { i ->
                    val o = a.getJSONObject(i)
                    Cluster(o.getString("id"), o.getString("r"), o.getJSONArray("it").strings(), o.optInt("n", 1), o.optLong("f"), o.optLong("l"), o.optString("th").ifEmpty { null })
                }
            }
            val brief = j.optJSONArray("brief")?.let { a -> (0 until a.length()).map { a.getJSONObject(it).let { b -> b.getString("c") to b.optString("s") } } } ?: emptyList()
            val optional = j.optJSONObject("groups")?.keys()?.asSequence()?.toSet() ?: emptySet()
            return News(j.optLong("generated"), src, items, cl, brief, optional)
        }
    }
}
