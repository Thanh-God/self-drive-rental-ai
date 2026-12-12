package com.carrental.modules.ai.chat;

import static org.junit.jupiter.api.Assertions.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * P8 held-out (13/12/2026): messages written independently of the rules (scripts/ai/evaluation/chat-p8) are read by
 * ChatQualityWishes and scored. The data's shape is asserted; the scores are measured and written to
 * target/p8-heldout/report.md, not used as a gate, so a held-out miss never turns into a lowered label.
 */
class ChatQualityWishesHeldoutTest {
    static final List<String> HEADER = List.of("ma_ca", "nhom", "tin_nhan", "nhan", "tu_choi", "ngoai_nhan", "ghi_chu");
    static final Set<String> GROUPS = Set.of("mot_nhan", "nhieu_nhan", "tu_choi", "ngoai_nhan", "tron", "khong_mong_muon");

    record Case(String id, String group, String message, Set<String> tags, Set<String> declined, boolean outside) {}

    static Path dataset() {
        for (var p : List.of(Path.of("../scripts/ai/evaluation/chat-p8/heldout-input.csv"),
                             Path.of("scripts/ai/evaluation/chat-p8/heldout-input.csv")))
            if (Files.exists(p)) return p;
        return fail("chat-p8/heldout-input.csv not found");
    }

    /** RFC 4180 rows: commas, double quotes around a cell, "" for a quote inside it. */
    static List<List<String>> csv(String text) {
        var rows = new ArrayList<List<String>>();
        var row = new ArrayList<String>();
        var cell = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quoted) {
                if (c == '"' && i + 1 < text.length() && text.charAt(i + 1) == '"') { cell.append('"'); i++; }
                else if (c == '"') quoted = false;
                else cell.append(c);
            } else if (c == '"') quoted = true;
            else if (c == ',') { row.add(cell.toString()); cell.setLength(0); }
            else if (c == '\n' || c == '\r') {
                if (c == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') i++;
                row.add(cell.toString()); cell.setLength(0);
                if (!(row.size() == 1 && row.get(0).isEmpty())) rows.add(row);
                row = new ArrayList<>();
            } else cell.append(c);
        }
        assertFalse(quoted, "unterminated quote");
        if (cell.length() > 0 || !row.isEmpty()) { row.add(cell.toString()); rows.add(row); }
        return rows;
    }

    static Set<String> labels(String cell, String id) {
        var out = new HashSet<String>();
        if (cell.isBlank()) return out;
        for (var s : cell.split("\\|")) {
            var t = s.strip();
            assertTrue(ChatQualityWishes.TAGS.contains(t), id + ": unknown tag '" + t + "'");
            assertTrue(out.add(t), id + ": tag repeated");
        }
        return out;
    }

    static List<Case> cases() throws IOException {
        var text = Files.readString(dataset(), StandardCharsets.UTF_8);
        assertFalse(text.startsWith("﻿"), "no BOM");
        var rows = csv(text);
        assertEquals(HEADER, rows.get(0), "header");
        var ids = new HashSet<String>();
        var out = new ArrayList<Case>();
        for (var r : rows.subList(1, rows.size())) {
            assertEquals(HEADER.size(), r.size(), "columns in " + r);
            String id = r.get(0);
            assertTrue(id.matches("P8H-\\d{3}"), "id " + id);
            assertTrue(ids.add(id), "duplicate " + id);
            assertTrue(GROUPS.contains(r.get(1)), id + ": group " + r.get(1));
            assertFalse(r.get(2).isBlank(), id + ": empty message");
            assertTrue(r.get(5).equals("0") || r.get(5).equals("1"), id + ": ngoai_nhan " + r.get(5));
            var tags = labels(r.get(3), id);
            var declined = labels(r.get(4), id);
            assertTrue(tags.stream().noneMatch(declined::contains), id + ": a tag both wanted and declined");
            out.add(new Case(id, r.get(1), r.get(2), tags, declined, r.get(5).equals("1")));
        }
        return out;
    }

    @Test
    void theHeldoutIsWellFormedAndCoversEveryGroupAndTag() throws IOException {
        var cases = cases();
        assertTrue(cases.size() >= 100, "at least 100 cases, got " + cases.size());
        for (var g : GROUPS) assertTrue(cases.stream().anyMatch(c -> c.group().equals(g)), "group " + g);
        for (var t : ChatQualityWishes.TAGS)
            assertTrue(cases.stream().filter(c -> c.tags().contains(t)).count() >= 20, "wanted " + t);
        assertTrue(cases.stream().filter(c -> !c.declined().isEmpty()).count() >= 10, "declined cases");
        assertTrue(cases.stream().filter(Case::outside).count() >= 20, "outside-tag cases");
        assertEquals(cases.size(), cases.stream().map(c -> c.message().strip()).distinct().count(), "messages repeat");
    }

    /** Measures the rules on the held-out; writes the report and the misses. Asserts the scoring ran on every case. */
    @Test
    void scoreTheRulesOnTheHeldout() throws IOException {
        var cases = cases();
        int tagsOk = 0, declinedOk = 0, outsideOk = 0, allOk = 0;
        Map<String, int[]> perTag = new LinkedHashMap<>(); // tp, fp, fn
        for (var t : ChatQualityWishes.TAGS) perTag.put(t, new int[3]);
        Map<String, int[]> perGroup = new LinkedHashMap<>(); // all-correct, total
        var misses = new StringBuilder();
        for (var c : cases) {
            var read = ChatQualityWishes.read(c.message());
            var tags = new HashSet<>(read.tags());
            var declined = new HashSet<>(read.declined());
            boolean outside = !read.unsupported().isEmpty();
            boolean t = tags.equals(c.tags()), d = declined.equals(c.declined()), o = outside == c.outside();
            for (var tag : ChatQualityWishes.TAGS) {
                var n = perTag.get(tag);
                if (tags.contains(tag) && c.tags().contains(tag)) n[0]++;
                else if (tags.contains(tag)) n[1]++;
                else if (c.tags().contains(tag)) n[2]++;
            }
            if (t) tagsOk++;
            if (d) declinedOk++;
            if (o) outsideOk++;
            var g = perGroup.computeIfAbsent(c.group(), k -> new int[2]);
            g[1]++;
            if (t && d && o) { allOk++; g[0]++; }
            else misses.append("| ").append(c.id()).append(" | ").append(c.group()).append(" | ")
                .append(c.message().replace("|", "/")).append(" | ").append(c.tags()).append(" / ").append(c.declined())
                .append(" / ").append(c.outside() ? 1 : 0).append(" | ").append(read.tags()).append(" / ")
                .append(read.declined()).append(" / ").append(outside ? 1 : 0).append(" |\n");
        }
        int n = cases.size();
        var report = new StringBuilder("# P8 held-out: ChatQualityWishes\n\n")
            .append("Cases: ").append(n).append("\n\n")
            .append("| Measure | Correct | Rate |\n|---|---|---|\n")
            .append(row("All three right", allOk, n)).append(row("Wanted tags (exact set)", tagsOk, n))
            .append(row("Declined tags (exact set)", declinedOk, n)).append(row("Outside-tag wish noticed", outsideOk, n))
            .append("\n| Tag | Precision | Recall | TP/FP/FN |\n|---|---|---|---|\n");
        perTag.forEach((tag, v) -> report.append("| ").append(tag).append(" | ").append(pct(v[0], v[0] + v[1]))
            .append(" | ").append(pct(v[0], v[0] + v[2])).append(" | ").append(Arrays.toString(v)).append(" |\n"));
        report.append("\n| Group | All right |\n|---|---|\n");
        perGroup.forEach((g, v) -> report.append(row(g, v[0], v[1])));
        report.append("\n## Misses (expected wanted / declined / outside | read)\n\n| Case | Group | Message | Expected | Read |\n|---|---|---|---|---|\n")
            .append(misses);
        var out = Path.of("target", "p8-heldout");
        Files.createDirectories(out);
        Files.writeString(out.resolve("report.md"), report, StandardCharsets.UTF_8);
        System.out.println("P8 held-out: all right " + allOk + "/" + n + ", tags " + tagsOk + "/" + n
            + ", declined " + declinedOk + "/" + n + ", outside " + outsideOk + "/" + n);
        assertEquals(n, perGroup.values().stream().mapToInt(v -> v[1]).sum(), "every case scored");
    }

    static String row(String name, int ok, int total) {
        return "| " + name + " | " + ok + "/" + total + " | " + pct(ok, total) + " |\n";
    }

    static String pct(int a, int b) {
        return b == 0 ? "-" : String.format(java.util.Locale.ROOT, "%.1f%%", 100.0 * a / b);
    }

    /** The labels were locked on 13/12/2026, before the first score; a change shows here instead of passing silently. */
    static final String LOCKED_SHA256 = "c6f7f8ffabe47e3636a19433e721a7acbfdb0e29c42767c8d5674cb1c5c3b966";

    @Test
    void theHeldoutIsLocked() throws Exception {
        var text = Files.readString(dataset(), StandardCharsets.UTF_8).replace("\r\n", "\n");
        var digest = java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
        assertEquals(LOCKED_SHA256, java.util.HexFormat.of().formatHex(digest));
    }

    @Test
    void theCsvReaderHandlesQuotesCommasAndCrlf() {
        assertEquals(List.of(List.of("a", "b, c", "say \"hi\""), List.of("d", "", "e")),
            csv("a,\"b, c\",\"say \"\"hi\"\"\"\r\nd,,e\n"));
    }
}
