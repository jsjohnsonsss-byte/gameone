# Сборка «Неонового Рикошета» под Android

## Структура

```
index.html, entities.js, audio.js, game.js   ← сама игра (источник истины)
neon-ricochet-mobile/                        ← Android-обёртка (Capacitor)
├── package.json
├── capacitor.config.json
├── scripts/
│   ├── sync-web.mjs         копирует игру в www/
│   ├── serve.mjs            локальный статик-сервер
│   ├── check.mjs            статические проверки
│   ├── smoke.mjs            headless-прогон логики
│   └── prepare-android.mjs  cap add android + патчи
├── android-overlay/
│   └── MainActivity.java.tmpl
├── www/                     генерируется, в git не попадает
└── android/                 генерируется, в git не попадает
.github/workflows/android.yml
```

---

## 1. Локальный запуск в браузере (30 секунд)

```bash
cd neon-ricochet-mobile
npm install
npm run dev
```

Откройте <http://localhost:8080>. С телефона в той же Wi-Fi — `http://<LAN-IP>:8080`
(IP печатается в консоли сервера).

`npm run dev` сначала пересобирает `www/` из корневых файлов, потом поднимает сервер.
Любая правка в `index.html`/`*.js` в корне → `Ctrl+C` → `npm run dev` снова
(или `npm run sync:web` и F5).

## 2. Автопроверки без браузера

```bash
cd neon-ricochet-mobile
npm test
```

- `check.mjs` — все 4 файла на месте, порядок `<script>` = `entities → audio → game`,
  нет `type="module"`, нет внешних `http(s)`-ресурсов, `canvas` имеет `id`,
  `capacitor.config.json` валиден, все npm-скрипты на месте.
- `smoke.mjs` — поднимает `node:vm`-контекст с заглушками `document` / `canvas` /
  `AudioContext` / `localStorage`, загружает три скрипта и прогоняет 600 кадров
  физики + проверяет комбо, бонусы, щит, game over, паузу и запись рекорда.

Каждый сценарий изолирован: падение одного блока печатает точную причину
(`✗ кадр 37: render() упал → TypeError: ...`) и не обрывает остальные.

Раздельно: `npm run test:check`, `npm run test:smoke`.

## 3. Локальная сборка APK

Нужны: JDK 17, Android SDK (`ANDROID_HOME`), packages `platforms;android-34`,
`build-tools;34.0.0`, `platform-tools`.

```bash
cd neon-ricochet-mobile
npm run android:prepare     # создаст android/, добавит portrait + immersive
npm run android:sync        # скопирует www/ внутрь android
cd android
./gradlew assembleDebug     # Windows: gradlew.bat assembleDebug
```

Результат: `neon-ricochet-mobile/android/app/build/outputs/apk/debug/app-debug.apk`

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Или через Android Studio: `npx cap open android` → зелёный ▶.

### Что именно патчит `prepare-android.mjs`

1. `npx cap add android`, если папки нет.
2. `AndroidManifest.xml` → `android:screenOrientation="portrait"` на `.MainActivity`.
3. `app/src/main/java/<appId>/MainActivity.java` → версия из `android-overlay/`
   (edge-to-edge, скрытые системные бары, `FLAG_KEEP_SCREEN_ON`, чёрный фон WebView).
4. Если задан `NEON_SIGN=1` — вставляет `signingConfigs.release` в `app/build.gradle`,
   читая пути/пароли из переменных окружения `NEON_*`.

Скрипт **падает с ошибкой**, если шаблон Capacitor изменился и ожидаемая строка
(`android:name=".MainActivity"`, `buildTypes { release {`) не найдена. Молча собирать
«неправильный» APK он не будет.

## 4. GitHub Actions

`.github/workflows/android.yml`:

| Job | Когда | Что делает |
|---|---|---|
| `test` | push, PR, вручную | `npm run check` + `npm run smoke`, логи в артефакт `test-logs` |
| `debug-apk` | push, PR, вручную | Собирает `app-debug.apk`, кладёт в Artifacts |
| `release-aab` | только вручную с `release: true` | Собирает подписанный `app-release.aab` |

Скачать: вкладка **Actions** → нужный run → блок **Artifacts** →
`neon-ricochet-debug-apk`. Распаковать — внутри `app-debug.apk`.
На телефоне разрешить «Установка из неизвестных источников».

### Версии экшенов и окружение

Пинning сознательно минимальный:

| Экшен | Версия | Примечание |
|---|---|---|
| `actions/checkout` | `v5` | Node 24 |
| `actions/setup-node` | `v5` | Node 24, ставит Node 22 |
| `actions/setup-java` | `v4` | работает; предупреждение о депрекации информационное |
| `gradle/actions/setup-gradle` | `v4` | кэш Gradle |
| `actions/upload-artifact` | `v4` | артефакты |

**`android-actions/setup-android` не используется.** Он собран под Node 20,
принудительно исполняется на Node 24 и падал на шаге «Android SDK» (run #3).
Вместо него — shell-шаг, который:

1. находит предустановленный SDK (`ANDROID_SDK_ROOT` → `ANDROID_HOME` →
   `/usr/local/lib/android/sdk`);
2. экспортирует `ANDROID_SDK_ROOT` / `ANDROID_HOME` в `$GITHUB_ENV` для всех
   последующих шагов;
3. кладёт файлы лицензий в `$SDK/licenses` (без интерактивного `sdkmanager --licenses`);
4. доставляет только отсутствующие пакеты: `platforms;android-34`,
   `build-tools;34.0.0`, `platform-tools`;
5. печатает `java -version` и фактические пути — для диагностики.

Если образ раннера обновится и нужных пакетов не окажется, шаг доставит их сам;
если `sdkmanager` не найдётся, AGP скачает компоненты при сборке (лицензии уже приняты).

### Секреты для релиза

`Settings → Secrets and variables → Actions → New repository secret`:

| Секрет | Значение |
|---|---|
| `NEON_KEYSTORE_BASE64` | keystore, закодированный в base64 |
| `NEON_STORE_PASSWORD` | пароль keystore |
| `NEON_KEY_ALIAS` | alias ключа |
| `NEON_KEY_PASSWORD` | пароль ключа |

Кодирование keystore:

```bash
# Linux
base64 -w0 neon-ricochet-release.keystore > keystore.b64
# macOS
base64 -i neon-ricochet-release.keystore -o keystore.b64
```

Создание keystore (один раз, **бекапить в менеджер паролей**):

```bash
keytool -genkey -v \
  -keystore neon-ricochet-release.keystore \
  -alias neon-ricochet \
  -keyalg RSA -keysize 2048 \
  -validity 10000 \
  -dname "CN=Neon Ricochet, O=Indie, C=RU"
```

### Запуск релизной сборки

1. Actions → **Android** → **Run workflow**.
2. Ветка `main`, `release` = **true** → **Run workflow**.
3. Через ~5 минут — `neon-ricochet-release-aab` в Artifacts.
4. Загрузить `.aab` в Play Console → Internal testing.

## 5. Перед публикацией

- [ ] `capacitor.config.json` → `android.webContentsDebuggingEnabled: false` (уже стоит `false`).
- [ ] `appId` заменён с `com.example.neonricochet` на свой домен-в-обратном-порядке.
      Менять **до первого релиза в Play** — после смены appId приложение считается новым.
- [ ] `versionCode` в `android/app/build.gradle` увеличивается на +1 каждый релиз
      (`versionName` — SemVer).
- [ ] Иконка: `res` → New → Image Asset (Adaptive + Legacy), фон `#05060B`.
- [ ] Тест на реальном устройстве в авиарежиме.

## 6. Если CI упал

| Симптом | Причина и что делать |
|---|---|
| `✗ Проверки не пройдены` в job `test` | Точная причина в артефакте `test-logs` (`check.log` / `smoke.log`) |
| `✗ кадр N: render() упал → TypeError` | Реальная ошибка в игровом коде; стек указан в логе |
| `✗ порядок скриптов неверный: ...` | В `index.html` нарушен порядок `entities → audio → game` |
| `Android SDK` шаг упал | Шаг больше не зависит от стороннего экшена; проверьте, что раннер `ubuntu-latest` и в логе есть `SDK: /usr/local/lib/android/sdk` |
| `SDK location not found` | Не отработал экспорт `ANDROID_SDK_ROOT`; проверьте шаг «Версии инструментов» |
| `Failed to find target with hash string 'android-34'` | Шаг доустановки не смог скачать платформу — смотрите лог `Доустанавливаю:` |
| `SigningConfig "release" not found` | `NEON_SIGN=1` без keystore: проверьте секрет `NEON_KEYSTORE_BASE64` |
| Предупреждения `Node.js 20 is deprecated` | Информационные. Касаются только `setup-java@v4`; на результат не влияют |

Полный лог Gradle при падении сборки — в артефакте `gradle-debug-log` /
`gradle-release-log`.