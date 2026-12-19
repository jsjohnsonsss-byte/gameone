# Сборка DualForge AI APK (Android 9+)

## Цель
Собрать полностью рабочий APK-файл из текущего репозитория (`src/modules/game.js` и т.д.) с поддержкой Android 9+ (API 28+), вертикальной ориентацией, без звука и интернета.

## Требования
- Node.js ≥ 18
- Java JDK ≥ 11 (для Gradle)
- Android SDK (Build Tools 34+, Platform Android 14+)
- `gradle` ≥ 8.0
- `adb` (опционально, для тестов)

## Шаг 1: Подготовка структуры
Создай рабочую директорию и скопируй исходники:
```bash
mkdir df-apk && cd df-apk
mkdir -p app/src/main/assets
cp -r ../src/modules/* app/src/main/assets/
cp ../.ai-rules.md app/src/main/assets/
cp ../ARCHITECTURE.md app/src/main/assets/
cp ../DEVLOG.md app/src/main/assets/
```

## Шаг 2: Создание шаблона Android-проекта
Создай `app/build.gradle.kts`:

````kotlin:app/build.gradle.kts
plugins {
    id("com.android.application")
}

android {
    namespace = "ai.dualforge"
    compileSdk = 34

    defaultConfig {
        applicationId = "ai.dualforge"
        minSdk = 28
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
        resConfigs("en", "ru")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    aaptOptions {
        noCompress("js", "json", "md")
    }

    packaging {
        resources.excludes += "META-INF/*.kotlin_metadata"
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
}