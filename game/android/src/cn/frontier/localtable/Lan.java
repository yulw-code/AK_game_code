package cn.frontier.localtable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.Closeable;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Only RFC1918 / link-local IPv4 on local interfaces. No DNS, external
 * rendezvous, credentials or bundled assets are involved in discovery. */
final class Lan implements Closeable {
    static final int PORT = 37682;
    static final int DISCOVERY = 37683;
    static final String TYPE = "FRONTIER_ROOM_1";
    static final byte[] PROBE = "FRONTIER_DISCOVER_1".getBytes(StandardCharsets.US_ASCII);
    private volatile DatagramSocket listening;
    private volatile byte[] beacon;

    static boolean allowed(InetAddress address) {
        return address instanceof Inet4Address && (address.isSiteLocalAddress() || address.isLinkLocalAddress());
    }

    static boolean privateLiteral(String name) {
        if (name == null || name.length() > 15) return false;
        String[] parts = name.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] a = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return false;
            a[i] = Integer.parseInt(parts[i]);
            if (a[i] > 255) return false;
        }
        return a[0] == 10 || a[0] == 172 && a[1] >= 16 && a[1] <= 31 ||
            a[0] == 192 && a[1] == 168 || a[0] == 169 && a[1] == 254;
    }

    static Map<InetAddress, InetAddress> addresses() {
        Map<InetAddress, InetAddress> out = new LinkedHashMap<>();
        try {
            Enumeration<NetworkInterface> all = NetworkInterface.getNetworkInterfaces();
            if (all == null) return out;
            for (NetworkInterface nic : Collections.list(all)) {
                if (!nic.isUp() || nic.isLoopback() || nic.isPointToPoint()) continue;
                // Phones often have a private IPv4 on a cellular or VPN interface.
                // Never offer those interfaces as a local Wi-Fi host.
                String name = nic.getName().toLowerCase(Locale.ROOT);
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun") ||
                    name.startsWith("pdp") || name.startsWith("ipsec") || name.startsWith("v4-")) continue;
                for (InterfaceAddress item : nic.getInterfaceAddresses()) {
                    InetAddress a = item.getAddress(), b = item.getBroadcast();
                    // UDP may be unavailable while TCP by address still works.
                    if (allowed(a)) out.put(a, b instanceof Inet4Address ? b : null);
                }
            }
        } catch (SocketException | SecurityException ignored) { }
        return out;
    }

    static String url(InetAddress a, int port) {
        return "http://" + a.getHostAddress() + ":" + port + "/";
    }

    static byte[] announcement(JSONObject summary, int port) throws Exception {
        if (!"lobby".equals(summary.optString("phase"))) throw new IllegalArgumentException("Not a lobby");
        JSONObject out = new JSONObject(summary.toString());
        out.put("type", TYPE).put("port", port);
        return out.toString().getBytes(StandardCharsets.UTF_8);
    }

    synchronized void publish(JSONObject summary, int port) {
        try {
            beacon = announcement(summary, port);
            if (listening != null && !listening.isClosed()) return;
            DatagramSocket socket = new DatagramSocket(DISCOVERY);
            listening = socket;
            Thread t = new Thread(() -> reply(socket), "frontier-discovery");
            t.setDaemon(true);
            t.start();
        } catch (Exception ignored) {
            // The TCP room stays accessible by address when UDP is unavailable.
        }
    }

    private void reply(DatagramSocket socket) {
        byte[] buf = new byte[128];
        Map<InetAddress, Long> recent = new LinkedHashMap<>();
        while (!socket.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                socket.receive(p);
                byte[] live = beacon;
                if (live == null || !allowed(p.getAddress()) || p.getLength() != PROBE.length ||
                    !Arrays.equals(Arrays.copyOf(buf, p.getLength()), PROBE)) continue;
                long now = System.nanoTime();
                Long last = recent.get(p.getAddress());
                if (p.getPort() <= 0 || (last != null && now - last < 200_000_000L)) continue;
                if (recent.size() >= 128) recent.remove(recent.keySet().iterator().next());
                recent.put(p.getAddress(), now);
                socket.send(new DatagramPacket(live, live.length, p.getAddress(), p.getPort()));
            } catch (Exception e) {
                if (socket.isClosed()) break;
            }
        }
    }

    static JSONObject discover() throws Exception {
        Map<InetAddress, InetAddress> nics = addresses();
        ArrayList<JSONObject> rooms = new ArrayList<>();
        Set<String> found = new HashSet<>();
        List<DatagramSocket> probes = new ArrayList<>();
        try {
            // A phone can keep mobile data as the default route while using
            // an offline Wi-Fi LAN. Bind each probe to the matching address.
            for (Map.Entry<InetAddress, InetAddress> nic : nics.entrySet()) {
                if (nic.getValue() == null) continue;
                DatagramSocket socket = null;
                try {
                    socket = new DatagramSocket(0, nic.getKey());
                    socket.setBroadcast(true);
                    socket.send(new DatagramPacket(PROBE, PROBE.length, nic.getValue(), DISCOVERY));
                    probes.add(socket);
                } catch (Exception unavailable) { if (socket != null) socket.close(); }
            }
            final long deadline = System.nanoTime() + 1_200_000_000L;
            byte[] buf = new byte[1025];
            int i = 0;
            while (!probes.isEmpty() && System.nanoTime() < deadline && rooms.size() < 32) {
                DatagramSocket socket = probes.get(i++ % probes.size());
                DatagramPacket response = new DatagramPacket(buf, buf.length);
                try {
                    int ms = (int)((deadline - System.nanoTime()) / 1_000_000L);
                    socket.setSoTimeout(Math.max(1, probes.size() > 1 ? Math.min(ms, 60) : ms));
                    socket.receive(response);
                } catch (SocketTimeoutException timeout) { continue; }
                catch (Exception disconnected) {
                    socket.close();
                    probes.remove(socket);
                    continue;
                }
                if (response.getLength() > 1024 || response.getPort() != DISCOVERY ||
                    !allowed(response.getAddress()) || nics.containsKey(response.getAddress())) continue;
                try {
                    JSONObject input = new JSONObject(new String(buf, 0, response.getLength(), StandardCharsets.UTF_8));
                    JSONObject room = publicRoom(input, response.getAddress());
                    if (room != null && found.add(room.getString("id"))) rooms.add(room);
                } catch (Exception malformed) { /* Ignore other UDP traffic. */ }
            }
        } finally {
            for (DatagramSocket socket : probes) socket.close();
        }
        rooms.sort((a,b) -> Integer.compare(b.optInt("free"), a.optInt("free")));
        return new JSONObject().put("ok", true).put("rooms", new JSONArray(rooms));
    }

    static JSONObject publicRoom(JSONObject input, InetAddress address) throws Exception {
        for (String key : new String[]{"port", "size", "free", "version"}) {
            Object value = input.opt(key);
            if (!(value instanceof Integer || value instanceof Long)) return null;
            long number = ((Number)value).longValue();
            if (number < 0 || number > 65535) return null;
        }
        for (String key : new String[]{"type", "id", "name", "phase"})
            if (!(input.opt(key) instanceof String)) return null;
        int port = input.getInt("port"), size = input.getInt("size"), free = input.getInt("free");
        String id = input.getString("id"), phase = input.getString("phase"), name = input.getString("name");
        if (!allowed(address) || !TYPE.equals(input.getString("type")) || input.getInt("version") != 1 ||
            port < 1 || port > 65535 || size < 2 || size > 4 || free < 0 || free >= size ||
            !id.matches("[a-f0-9]{16}") || !"lobby".equals(phase) || name.trim().isEmpty() ||
            name.length() > 64 || name.matches("(?s).*[<>\\p{Cntrl}\\x80-\\x9f\\u202a-\\u202e\\u2066-\\u2069].*")) return null;
        // Keep valid legacy announcements visible so the UI can explain
        // why the peer is incompatible. Never synthesize its release or code.
        String release = input.opt("release") instanceof String ? input.getString("release") : "";
        String code = input.opt("code") instanceof String ? input.getString("code") : "";
        Object gameNo = input.opt("gameNo");
        int round = input.optInt("round");
        return new JSONObject().put("id", id).put("name", name).put("phase", phase)
            .put("enterprise", Boolean.TRUE.equals(input.opt("enterprise")) ? Boolean.TRUE : null)
            .put("infected", Boolean.TRUE.equals(input.opt("enterprise")) && Boolean.TRUE.equals(input.opt("infected")) ? Boolean.TRUE : null)
            .put("size", size).put("free", free).put("open", true).put("version", 1)
            .put("release", release.matches("[0-9A-Za-z.+-]{1,40}") ? release : null)
            .put("code", code.matches("[0-9]{6}") ? code : null)
            .put("gameNo", (gameNo instanceof Integer || gameNo instanceof Long)
                && ((Number)gameNo).longValue() > 0 && ((Number)gameNo).longValue() <= 9007199254740991L ? gameNo : null)
            .put("round", round >= 0 && round <= 8 ? round : 0).put("rev", Math.max(0, input.optInt("rev")))
            .put("url", url(address, port));
    }

    @Override public synchronized void close() {
        beacon = null;
        if (listening != null) listening.close();
        listening = null;
    }
}
