package com.paymentledger.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * Moves files between this app and the rest of the phone.
 *
 * In: when a share file is opened with this app ("Open with") or shared to
 * it ("Share to"), its bytes are kept here until the web app takes them
 * (takeReceived). A "fileReceived" event tells a running app to look.
 *
 * Out: shareFile writes a file to the app's cache and opens Android's share
 * sheet, so the person can send it by WhatsApp, email, Drive or Bluetooth.
 */
@CapacitorPlugin(name = "SharedFiles")
public class SharedFilesPlugin extends Plugin {

    /** Largest file accepted from outside (far above any real ledger). */
    private static final long MAX_BYTES = 50L * 1024 * 1024;
    private static final String OUT_DIR = "shared";

    private JSObject received;

    @Override
    public void load() {
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = streamOf(intent);
        }
        if (uri == null) return;

        // Handle each intent once, even if the activity is recreated.
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);

        final Uri source = uri;
        new Thread(() -> readReceived(source)).start();
    }

    @SuppressWarnings("deprecation")
    private Uri streamOf(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }
        Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return extra instanceof Uri ? (Uri) extra : null;
    }

    private void readReceived(Uri uri) {
        JSObject file = new JSObject();
        file.put("name", displayName(uri));
        try {
            file.put("data", Base64.encodeToString(readAll(uri), Base64.NO_WRAP));
        } catch (Exception e) {
            file.put("error", "The file could not be read.");
        }
        synchronized (this) {
            received = file;
        }
        // Kept until the web app listens, in case it is still starting.
        notifyListeners("fileReceived", new JSObject(), true);
    }

    private String displayName(Uri uri) {
        String name = null;
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
            } catch (Exception ignored) {
                // Some apps do not give a name; the file is still read.
            }
        }
        if (name == null) name = uri.getLastPathSegment();
        return name == null ? "shared file" : name;
    }

    private byte[] readAll(Uri uri) throws IOException {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("no stream");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_BYTES) throw new IOException("too large");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    /** Returns the last received file ({name, data} or {name, error}) once, or an empty object. */
    @PluginMethod
    public void takeReceived(PluginCall call) {
        JSObject file;
        synchronized (this) {
            file = received;
            received = null;
        }
        call.resolve(file == null ? new JSObject() : file);
    }

    /** Opens the share sheet for a file: {name, data (base64), mimeType, title}. */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String title = call.getString("title", name);
        if (name == null || data == null) {
            call.reject("name and data are required");
            return;
        }
        // Only a plain file name, never a path.
        String safeName = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");

        try {
            File dir = new File(getContext().getCacheDir(), OUT_DIR);
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("cannot create folder");
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();

            File file = new File(dir, safeName);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }

            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeType);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, title);
            send.setClipData(ClipData.newRawUri(safeName, uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // Sending a file to this same app makes no sense: leave it off the list.
            chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS,
                    new android.content.ComponentName[] { new android.content.ComponentName(getContext(), MainActivity.class) });
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("The file could not be shared.", e);
        }
    }
}
