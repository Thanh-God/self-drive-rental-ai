package com.carrental.modules.ai.chat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * P8 (owner, 12/12/2026): quality wishes in the customer's words, read by rules (no model). Three wishes map to the
 * amenity tags Admin attaches to cars; a few others are recognised only to say the chat cannot sort by them yet.
 * A wish the customer declines ("không cần cốp rộng") is not read.
 */
final class ChatQualityWishes {
    static final String FUEL = "Tiết kiệm nhiên liệu", SEATS = "Ghế êm, rộng", TRUNK = "Cốp rộng";
    /** The approved tags, in the order they are shown. */
    static final List<String> TAGS = List.of(FUEL, SEATS, TRUNK);

    record Read(List<String> tags, List<String> unsupported) {
        boolean any() { return !tags.isEmpty() || !unsupported.isEmpty(); }
    }

    private static final Map<String, Pattern> TAGGED = new LinkedHashMap<>();
    private static final Map<String, Pattern> UNSUPPORTED = new LinkedHashMap<>();
    static {
        TAGGED.put(FUEL, Pattern.compile("\\b(?:tiet kiem (?:xang|nhien lieu|dau|nang luong)"
            + "|(?:it|do|khong|ko) (?:hao|ton|an|uong) (?:xang|nhien lieu|dau)|(?:hao|ton|an|uong) (?:xang|nhien lieu|dau) it)\\b"));
        TAGGED.put(SEATS, Pattern.compile("\\b(?:ghe (?:ngoi )?(?:em|rong|thoai mai|de chiu)|ngoi (?:em|thoai mai|rong|de chiu)"
            + "|rong rai|khong gian (?:rong|thoai mai)|di xa (?:khong|ko|it) (?:moi|met))\\b"));
        TAGGED.put(TRUNK, Pattern.compile("\\b(?:cop (?:xe )?(?:rong|to|lon|chua nhieu)|nhieu (?:hanh ly|do dac|vali|va li)"
            + "|(?:cho|chat|de) (?:nhieu |duoc )?(?:hanh ly|do dac|vali|va li))\\b"));
        UNSUPPORTED.put("chạy êm, ít xóc", Pattern.compile("\\b(?:chay em|em ai|(?:it|khong|ko|do)(?: qua)? (?:soc|xoc|rung|on)|cach am)\\b"));
        UNSUPPORTED.put("động cơ mạnh", Pattern.compile("\\b(?:(?:may|dong co) (?:manh|khoe|boc)|chay boc)\\b"));
        UNSUPPORTED.put("xe đời mới", Pattern.compile("\\b(?:doi moi|doi xe moi|xe moi tinh)\\b"));
    }
    private static final Pattern DECLINED = Pattern.compile("\\b(?:khong|ko|khoi|chang) (?:can|quan trong|yeu cau|bat buoc)(?: \\S+){0,2} $");

    private ChatQualityWishes() {}

    static Read read(String message) {
        if (message == null) return new Read(List.of(), List.of());
        var text = folded(message);
        var tags = new ArrayList<String>();
        for (var e : TAGGED.entrySet()) if (found(e.getValue(), text)) tags.add(e.getKey());
        var unsupported = new ArrayList<String>();
        for (var e : UNSUPPORTED.entrySet()) if (found(e.getValue(), text)) unsupported.add(e.getKey());
        return new Read(List.copyOf(tags), List.copyOf(unsupported));
    }

    private static StringBuilder folded(String message) {
        return new StringBuilder(" " + ChatService.fold(message).replaceAll("[^a-z0-9]+", " ").strip() + " ");
    }

    /**
     * The message folded, with every wish phrase (and a "không" just before it) blanked, so "chạy êm không xóc" is not
     * read as a negation of the branch named in the same message. Null stays null.
     */
    static String withoutWishes(String message) {
        if (message == null) return null;
        var text = folded(message);
        for (var p : List.of(TAGGED.values(), UNSUPPORTED.values()).stream().flatMap(java.util.Collection::stream).toList()) {
            Matcher m = p.matcher(text);
            while (m.find()) {
                for (int i = m.start(); i < m.end(); i++) text.setCharAt(i, ' ');
                m = p.matcher(text);
            }
        }
        return text.toString().replaceAll(" +", " ").strip();
    }

    /** A wish not declined just before it; its words are blanked so "ghế ngồi êm ái" is not read again as a ride wish. */
    private static boolean found(Pattern p, StringBuilder text) {
        boolean any = false;
        Matcher m = p.matcher(text);
        while (m.find()) {
            String before = text.substring(Math.max(0, m.start() - 30), m.start());
            if (!DECLINED.matcher(before).find()) any = true;
            for (int i = m.start(); i < m.end(); i++) text.setCharAt(i, ' ');
            m = p.matcher(text);
        }
        return any;
    }

    /** Tags kept from the search so far plus those read now, approved names only, in the approved order. */
    static List<String> merged(List<String> kept, List<String> now) {
        return TAGS.stream().filter(t -> kept != null && kept.contains(t) || now.contains(t)).toList();
    }
}
