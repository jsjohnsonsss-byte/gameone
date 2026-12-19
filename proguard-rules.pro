# DualForge AI: сохранить JS-модули и API
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class * {
    public *;
}
-dontwarn java.lang.invoke.*
-dontwarn sun.misc.*