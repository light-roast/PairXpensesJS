package com.filobooks.pairxpenses;

import android.content.Context;
import android.util.Base64;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class MobileSession {
    private static final String API = "https://pairxpenses.azurewebsites.net/api/Account/mobile/";
    private final SessionStore store;

    MobileSession(Context context) { store = new SessionStore(context); }

    String handle(JSONObject request) throws Exception {
        switch (request.getString("method")) {
            case "login":
                JSONObject login = post("login", new JSONObject()
                    .put("username", request.getString("username"))
                    .put("password", request.getString("password")));
                if (login == null) return "";
                String access = login.getString("accessToken");
                store.write(new JSONObject().put("sessionId", login.getString("sessionId"))
                    .put("refreshToken", login.getString("refreshToken")));
                return access;
            case "refresh":
                return refresh();
            case "logout":
                logout();
                return "";
            default:
                throw new IllegalArgumentException("Unknown session operation");
        }
    }

    private String refresh() throws Exception {
        JSONObject session = store.read();
        if (session == null) return "";
        // Persist the successor first so a lost response or app restart can retry the same rotation.
        if (!session.has("nextToken")) {
            byte[] bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
            session.put("nextToken", Base64.encodeToString(bytes, Base64.NO_WRAP));
            store.write(session);
        }
        JSONObject result = post("refresh", session);
        if (result == null) {
            store.clear();
            return "";
        }
        String access = result.getString("accessToken");
        session.put("refreshToken", session.getString("nextToken"));
        session.remove("nextToken");
        store.write(session);
        return access;
    }

    private void logout() throws Exception {
        JSONObject session = store.read();
        if (session == null) return;
        post("logout", session);
        if (session.has("nextToken")) {
            session.put("refreshToken", session.getString("nextToken"));
            post("logout", session);
        }
        store.clear();
    }

    private JSONObject post(String action, JSONObject body) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(API + action).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            try (OutputStream stream = connection.getOutputStream()) {
                stream.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status == 401) return null;
            if (status == 204) return new JSONObject();
            if (status != 200) throw new IOException("Session endpoint unavailable");
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                    connection.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder json = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) json.append(line);
                return new JSONObject(json.toString());
            }
        } finally {
            connection.disconnect();
        }
    }
}
