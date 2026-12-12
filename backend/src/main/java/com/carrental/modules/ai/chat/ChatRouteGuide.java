package com.carrental.modules.ai.chat;

import java.util.regex.Pattern;

/** Narrow guidance for stops along a journey, separate from pickup/return policy and vehicle search. */
final class ChatRouteGuide {
    static final String PLACES = "K-D07";
    static final String FUEL = "K-D08";
    private static final Pattern ROUTE = Pattern.compile(
        "\\b(doc (duong|tuyen)|tren (duong|tuyen|lo trinh)|giua (hai|2) (chi nhanh|kdrive|noi)|giua [a-z].* va [a-z].*|tu (?!ngay\\b)[a-z][a-z ]* (den|toi|sang|ra|vao) (?!ngay\\b)[a-z].*)\\b");
    /** A request to rent or find a car stays with vehicle search; only a fuel-station question is answered here then. */
    private static final Pattern RENTAL = Pattern.compile("\\b(thue|tim|dat|book)\\b.*\\bxe\\b|\\bxe\\b.*\\b(\\d+ cho|so tu dong|so san)\\b");
    private static final Pattern PLACES_TOPIC = Pattern.compile(
        "\\b(tham quan|cho ghe|diem ghe|ghe (tham|choi)|di choi|co gi choi)\\b");
    private static final Pattern FUEL_TOPIC = Pattern.compile(
        "\\b(tram (do )?xang|cay xang|do xang|(tram|cho|noi) sac|sac (dien|xe|tren duong|doc duong))\\b");

    private ChatRouteGuide() {}

    static String entry(String message) {
        String folded = ChatService.fold(message).replaceAll("[^a-z0-9]+", " ").strip();
        if (!ROUTE.matcher(folded).find()) return null;
        if (FUEL_TOPIC.matcher(folded).find()) return FUEL;
        if (RENTAL.matcher(folded).find()) return null;
        return PLACES_TOPIC.matcher(folded).find() ? PLACES : null;
    }
}
