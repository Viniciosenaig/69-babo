package br.com.babo69.homologacao;
import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.webkit.*;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;

// Test wrapper for the hosted Web/PWA. No native payment or authentication implementation.
public final class MainActivity extends Activity {
 private static final String HOME="https://69babo.com.br/";
 private static final int MEDIA=100, FILE=101;
 private WebView web;
 private ValueCallback<Uri[]> chooser;
 private PermissionRequest pending;
 private long pageEpoch=0, permissionEpoch=0;

 private boolean trusted(Uri u) {
  return u!=null && "https".equals(u.getScheme()) && "69babo.com.br".equalsIgnoreCase(u.getHost())
      && (u.getPort()==-1||u.getPort()==443) && u.getUserInfo()==null;
 }
 private boolean topTrusted(){return web!=null && web.getUrl()!=null && trusted(Uri.parse(web.getUrl()));}
 private void cancelPermission(){if(pending!=null){PermissionRequest r=pending;pending=null;r.deny();}}
 private void cancelChooser(){if(chooser!=null){ValueCallback<Uri[]> cb=chooser;chooser=null;cb.onReceiveValue(null);}}
 private boolean external(Uri u){
  if(trusted(u))return false;
  if(u!=null && "https".equals(u.getScheme()) && u.getHost()!=null && u.getUserInfo()==null){
   try{startActivity(new Intent(Intent.ACTION_VIEW,u).addCategory(Intent.CATEGORY_BROWSABLE));}
   catch(ActivityNotFoundException e){Toast.makeText(this,"Não foi possível abrir o link.",Toast.LENGTH_SHORT).show();}
  }
  return true; // deny every non-HTTPS scheme and all untrusted navigation in this WebView
 }
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  WebView.setWebContentsDebuggingEnabled(false);
  web=new WebView(this);
  web.setBackgroundColor(0xff0b0a12);
  WebSettings s=web.getSettings();
  s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
  s.setAllowFileAccess(false);s.setAllowContentAccess(false);
  s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);
  s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
  s.setMediaPlaybackRequiresUserGesture(true);
  if(Build.VERSION.SDK_INT>=26)s.setSafeBrowsingEnabled(true);
  CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
    if(!r.isForMainFrame())return !trusted(r.getUrl());
    return external(r.getUrl());
   }
   @Override public boolean shouldOverrideUrlLoading(WebView v,String url){return external(Uri.parse(url));}
   @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){
    pageEpoch++;cancelPermission();cancelChooser();
    if(!trusted(Uri.parse(url))){v.stopLoading();external(Uri.parse(url));v.loadUrl(HOME);}
   }
   @Override public void onReceivedSslError(WebView v,SslErrorHandler h,SslError e){h.cancel();}
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public void onPermissionRequest(PermissionRequest req){
    runOnUiThread(()->{
     if(!topTrusted()||!trusted(req.getOrigin())||pending!=null){req.deny();return;}
     List<String> missing=new ArrayList<>();
     for(String resource:req.getResources()){
      String permission;
      if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))permission=Manifest.permission.CAMERA;
      else if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource))permission=Manifest.permission.RECORD_AUDIO;
      else {req.deny();return;}
      if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED && !missing.contains(permission))missing.add(permission);
     }
     if(req.getResources().length==0){req.deny();return;}
     if(missing.isEmpty()){req.grant(req.getResources());return;}
     pending=req;permissionEpoch=pageEpoch;
     requestPermissions(missing.toArray(new String[0]),MEDIA);
    });
   }
   @Override public void onPermissionRequestCanceled(PermissionRequest req){if(pending==req)pending=null;}
   @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> cb,FileChooserParams params){
    if(view!=web||!topTrusted()){cb.onReceiveValue(null);return true;}
    cancelChooser();chooser=cb;
    Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);
    i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");
    i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*","audio/*"});
    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,false);i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    try{startActivityForResult(i,FILE);}catch(ActivityNotFoundException e){cancelChooser();}
    return true;
   }
  });
  setContentView(web);
  web.loadUrl(HOME);
 }
 @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
  super.onRequestPermissionsResult(code,permissions,results);
  if(code!=MEDIA||pending==null)return;
  PermissionRequest req=pending;pending=null;
  boolean allowed=results.length>0&&pageEpoch==permissionEpoch&&topTrusted()&&trusted(req.getOrigin());
  for(String resource:req.getResources()){
   String p=PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)?Manifest.permission.CAMERA:
      PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)?Manifest.permission.RECORD_AUDIO:null;
   allowed=allowed&&p!=null&&checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED;
  }
  if(allowed)req.grant(req.getResources());else req.deny();
 }
 @Override protected void onActivityResult(int code,int result,Intent data){
  super.onActivityResult(code,result,data);
  if(code!=FILE||chooser==null)return;
  ValueCallback<Uri[]> cb=chooser;chooser=null;
  Uri u=result==RESULT_OK&&data!=null?data.getData():null;
  try{
   if(!topTrusted()||u==null||!"content".equals(u.getScheme())){cb.onReceiveValue(null);return;}
   String mime=getContentResolver().getType(u);
   if(mime==null||!(mime.startsWith("image/")||mime.startsWith("video/")||mime.startsWith("audio/"))){cb.onReceiveValue(null);return;}
   cb.onReceiveValue(new Uri[]{u});
  }catch(Exception e){cb.onReceiveValue(null);}
 }
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onPause(){if(web!=null)web.onPause();super.onPause();}
 @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();}
 @Override protected void onDestroy(){cancelPermission();cancelChooser();if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}
