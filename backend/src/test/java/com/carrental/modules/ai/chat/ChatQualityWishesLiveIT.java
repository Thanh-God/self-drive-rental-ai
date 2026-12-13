package com.carrental.modules.ai.chat;

import static org.junit.jupiter.api.Assertions.*;

import com.carrental.modules.ai.AiRequestDeadline;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * P8-MODEL live measure (never part of the default suite; needs KDRIVE_EVAL_LIVE=1 and run_p8_live.py, which hands
 * the key to this process only). Each held-out message is asked once of the real chat model, as the next message of a
 * search already under way, and its reading of the quality wishes is scored three ways: the rules alone, the model
 * alone, and the two combined as the backend does (ChatQualityWishes.combine). The scores are measured, not a gate.
 */
@SpringBootTest(properties = {
    "app.jwt-secret=p8-live-eval-secret-at-least-32-bytes-long",
    "app.ai-criteria-provider=none", "app.ai-routing-enabled=false", "app.ai-chat-provider=gemini",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"
})
class ChatQualityWishesLiveIT {
    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", () -> "jdbc:h2:mem:p8_live;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        r.add("spring.datasource.username", () -> "sa");
        r.add("spring.datasource.password", () -> "");
    }

    @Autowired ChatModel model;
    @Autowired ChatPromptBuilder prompts;
    @Autowired ObjectMapper json;
    @Autowired com.carrental.modules.ai.knowledge.KnowledgeRetriever retriever;

    /** The search under way before each held-out message, so the message is read as part of it. */
    static final List<ChatPromptBuilder.Turn> HISTORY = List.of(
        new ChatPromptBuilder.Turn(ChatPromptBuilder.Role.USER, "Mình muốn thuê xe nhận tại Đà Nẵng từ 22/12/2026 đến 26/12/2026, 4 người."),
        new ChatPromptBuilder.Turn(ChatPromptBuilder.Role.ASSISTANT, "Mình đang tìm xe theo lịch này cho bạn."));

    @Test
    void measure() throws Exception {
        assertEquals("1", System.getenv("KDRIVE_EVAL_LIVE"), "Explicit live run required");
        assertEquals("gemini", model.provider());
        var out = Path.of(Objects.requireNonNull(System.getProperty("p8.output"), "p8.output"));
        long pace = Long.parseLong(System.getProperty("p8.paceMs", "5500"));
        assertTrue(pace >= 0 && pace <= 60_000);
        var rows = new ArrayList<Map<String, Object>>();
        var report = new StringBuilder("# P8 live: rules / model / combined\n\nModel: " + model.model() + "\n");
        for (var dir : System.getProperty("p8.sets", "chat-p8-v2,chat-p8-v3").split(",")) {
            var set = ChatQualityWishesHeldoutTest.SETS.stream().filter(s -> s.dir().equals(dir)).findFirst().orElseThrow();
            var only = System.getProperty("p8.ids", "");
            var cases = ChatQualityWishesHeldoutTest.cases(set).stream()
                .filter(c -> only.isBlank() || List.of(only.split(",")).contains(c.id())).toList();
            int[][] ok = new int[3][4]; // variant x (all, wanted, declined, outside)
            int errors = 0, searchIntent = 0;
            for (var c : cases) {
                Thread.sleep(pace);
                var row = new LinkedHashMap<String, Object>();
                row.put("set", dir);
                row.put("id", c.id());
                ChatContract.Quality quality = null;
                try {
                    var prompt = prompts.build(c.message(), HISTORY, retriever.candidates(c.message())); // as ChatService offers them
                    var reply = model.ask(prompt, AiRequestDeadline.start(Duration.ofSeconds(60)),
                        ChatContract.SearchHints.NONE);
                    row.put("intent", reply.intent());
                    if (reply.criteria() != null) { quality = reply.criteria().quality(); searchIntent++; }
                } catch (RuntimeException e) {
                    errors++;
                    row.put("error", e.getClass().getSimpleName());
                }
                if (quality != null) row.put("model", Map.of("wanted", quality.wanted(), "declined", quality.declined(), "other", quality.other()));
                var rules = ChatQualityWishes.read(c.message());
                var alone = quality == null ? new ChatQualityWishes.Read(List.of(), List.of(), List.of())
                    : new ChatQualityWishes.Read(quality.wanted(), quality.other() ? List.of(ChatQualityWishes.OTHER_WISHES) : List.of(), quality.declined());
                var variants = List.of(rules, alone, ChatQualityWishes.combine(rules, quality));
                for (int v = 0; v < 3; v++) {
                    var r = variants.get(v);
                    boolean w = new HashSet<>(r.tags()).equals(c.tags()), d = new HashSet<>(r.declined()).equals(c.declined()),
                        o = !r.unsupported().isEmpty() == c.outside();
                    if (w) ok[v][1]++;
                    if (d) ok[v][2]++;
                    if (o) ok[v][3]++;
                    if (w && d && o) ok[v][0]++;
                }
                var combined = variants.get(2);
                row.put("combined", Map.of("wanted", combined.tags(), "declined", combined.declined(), "other", !combined.unsupported().isEmpty()));
                rows.add(row);
            }
            int n = cases.size();
            report.append("\n## ").append(dir).append(" (").append(n).append(" cases; model errors ").append(errors)
                .append("; search intent with criteria ").append(searchIntent).append(")\n\n")
                .append("| Variant | All three right | Wanted | Declined | Outside |\n|---|---|---|---|---|\n");
            var names = List.of("Rules", "Model", "Combined");
            for (int v = 0; v < 3; v++)
                report.append("| ").append(names.get(v)).append(" | ").append(ok[v][0]).append('/').append(n).append(" | ")
                    .append(ok[v][1]).append('/').append(n).append(" | ").append(ok[v][2]).append('/').append(n).append(" | ")
                    .append(ok[v][3]).append('/').append(n).append(" |\n");
        }
        Files.createDirectories(out);
        Files.writeString(out.resolve("observations.json"), json.writerWithDefaultPrettyPrinter().writeValueAsString(rows), StandardCharsets.UTF_8);
        Files.writeString(out.resolve("report.md"), report, StandardCharsets.UTF_8);
        System.out.println(report);
        assertFalse(rows.isEmpty(), "every case was asked");
    }
}
