/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
package io.github.noelchan127.barquill;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.net.wifi.WifiNetworkSuggestion;
import android.os.Build;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Passes a scanned contact, event, network and so on to the phone's own app, which shows it for the user to confirm.
 * No permissions are needed, and nothing is dialled, sent or saved from here.
 */
final class Handover {
    private Handover() { }

    static void act(Activity a, String json) {
        try {
            JSONObject o = new JSONObject(json);
            Intent i = intent(o);
            if (i == null) { say(a, "This phone's Android version cannot do that from here"); return; }
            a.startActivity(i);
        } catch (ActivityNotFoundException e) {
            say(a, "No app on this phone can open that");
        } catch (Exception e) {
            say(a, "That did not work: " + e.getMessage());
        }
    }

    private static void say(Activity a, String text) { Toast.makeText(a, text, Toast.LENGTH_LONG).show(); }

    private static String digits(String s) { return s.replaceAll("[^0-9+*#,;]", ""); }

    private static Intent intent(JSONObject o) throws Exception {
        switch (o.getString("type")) {
            case "open": {
                Uri u = Uri.parse(o.getString("url"));
                if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new IllegalArgumentException("not a web link");
                return new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
            }
            case "phone":
                return new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", digits(o.getString("number")), null));
            case "sms":
                return new Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", digits(o.getString("number")), null)).putExtra("sms_body", o.optString("body"));
            case "email":
                return new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + Uri.encode(o.optString("to"), "@,")
                        + "?subject=" + Uri.encode(o.optString("subject")) + "&body=" + Uri.encode(o.optString("body"))));
            case "place": {
                String at = o.getString("lat") + "," + o.getString("lon"), name = o.optString("place");
                // An address without a position ("geo:0,0?q=…"): let the map search for it.
                if (!name.isEmpty() && Double.parseDouble(o.getString("lat")) == 0 && Double.parseDouble(o.getString("lon")) == 0) return new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(name)));
                return new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + at + "?q=" + at + (name.isEmpty() ? "" : "(" + Uri.encode(name) + ")")));
            }
            case "event":
                return new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                        .putExtra(CalendarContract.Events.TITLE, o.optString("title"))
                        .putExtra(CalendarContract.Events.EVENT_LOCATION, o.optString("place"))
                        .putExtra(CalendarContract.Events.DESCRIPTION, o.optString("details"))
                        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, o.getLong("start"))
                        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, o.getLong("end"))
                        .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, o.getBoolean("allDay"));
            case "contact":
                return contact(o);
            case "wifi":
                return Build.VERSION.SDK_INT >= 30 ? wifi(o) : null;
            default:
                throw new IllegalArgumentException("unknown kind");
        }
    }

    private static Intent contact(JSONObject o) throws Exception {
        Intent i = new Intent(Intent.ACTION_INSERT, ContactsContract.Contacts.CONTENT_URI)
                .putExtra(ContactsContract.Intents.Insert.NAME, o.optString("name"));
        ArrayList<ContentValues> rows = new ArrayList<>();
        String[] kinds = {"phones", "emails", "sites"};
        String[] types = {ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE, ContactsContract.CommonDataKinds.Website.CONTENT_ITEM_TYPE};
        for (int k = 0; k < kinds.length; k++) {
            JSONArray a = o.optJSONArray(kinds[k]);
            for (int n = 0; a != null && n < a.length(); n++) {
                ContentValues v = new ContentValues();
                v.put(ContactsContract.Data.MIMETYPE, types[k]);
                v.put(ContactsContract.Data.DATA1, a.getString(n)); // number, address or link, whichever the type holds
                rows.add(v);
            }
        }
        i.putParcelableArrayListExtra(ContactsContract.Intents.Insert.DATA, rows);
        put(i, ContactsContract.Intents.Insert.COMPANY, o.optString("company"));
        put(i, ContactsContract.Intents.Insert.JOB_TITLE, o.optString("job"));
        put(i, ContactsContract.Intents.Insert.POSTAL, o.optString("address"));
        put(i, ContactsContract.Intents.Insert.NOTES, o.optString("note"));
        return i;
    }

    private static void put(Intent i, String key, String value) { if (!value.isEmpty()) i.putExtra(key, value); }

    @androidx.annotation.RequiresApi(30)
    private static Intent wifi(JSONObject o) throws Exception {
        WifiNetworkSuggestion.Builder b = new WifiNetworkSuggestion.Builder().setSsid(o.getString("ssid")).setIsHiddenSsid(o.optBoolean("hidden"));
        String password = o.optString("password");
        if ("sae".equals(o.getString("security"))) b.setWpa3Passphrase(password);
        else if ("wpa".equals(o.getString("security"))) b.setWpa2Passphrase(password);
        ArrayList<WifiNetworkSuggestion> list = new ArrayList<>();
        list.add(b.build());
        return new Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, list);
    }
}
