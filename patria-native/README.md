# Patria Delivery — app nativa

Primera versión funcional de prueba para Android e iOS, con componentes React Native. No utiliza una página web ni un WebView. El binario Release incluye el código y funciona sin Metro o computadora encendida.

## Incluido

Jornadas, clientes manuales y reutilizables, Excel XLSX/CSV, edición de entregas, orden manual por arrastre, recorrido por cercanía con coordenadas, mapa, Waze/Maps, incidencias, cancelación/reprogramación, historial, respaldo JSON, español/hebreo y plantillas ES/HE/EN. Mensajes simulados con consentimiento y deduplicación por entrega/etapa. SQLite cifrado con SQLCipher; clave en Keychain/Keystore.

## Alcance de esta entrega

El instalador funciona en modo local de prueba. Se pueden crear jornadas y cargar clientes; los clientes iniciales son ficticios. WhatsApp real y sincronización entre teléfonos NO están activados. No se conecta automáticamente a la versión web anterior. Los datos se guardan en cada teléfono; exportar un respaldo antes de desinstalar. El respaldo JSON exportado no está cifrado y contiene los datos que el usuario decide compartir. La restauración desde JSON aún no está implementada.

La optimización usa distancia entre coordenadas guardadas, no tráfico ni geocodificación automática de direcciones. El mapa necesita internet para las imágenes de OpenStreetMap. La navegación externa y las llamadas necesitan las aplicaciones o servicios del teléfono. La distribución en App Store/Google Play no se ha realizado.

## Entorno y validación

Expo SDK 55, React Native 0.83.10, React 19.2, TypeScript. Xcode 26.2 y JDK 17; Android SDK 36 / NDK 27.1.12297006. Android mínimo API 24. La primera compilación se hizo localmente para evitar contratar servicios.

```sh
npm ci
npm run lint
npx tsc --noEmit
node --import tsx --test tests/*.test.ts
```

Pruebas de jornada completa, consentimiento, cambios de estado, importación, reintentos idempotentes, conflicto entre dos dispositivos y persistencia. Las pruebas concurrentes usan un servidor simulado, no una instancia Supabase desplegada.

## Compilar Android

Las carpetas `android/` e `ios/` del paquete fuente contienen los proyectos nativos. En un entorno con Java y Android SDK configurados:

```sh
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
```

Para firmar una actualización compatible con el APK entregado, conservar la clave privada original. El proyecto lee PATRIA_KEYSTORE y PATRIA_KEYSTORE_PASSWORD del entorno, alias `patria`. La clave original está fuera del paquete fuente, en la carpeta de trabajo local `work/signing/`; nunca incluirla en Git ni compartirla públicamente. Sin esas variables el proyecto usa la clave de depuración, que NO puede actualizar el APK entregado. Configurar credenciales propias para distribución en tiendas.

## Compilar iPhone

```sh
cd ios
pod install
open PATriaDelivery.xcworkspace
```

En Xcode, elegir el target PATriaDelivery, configurar Signing & Capabilities con el equipo Apple de la persona propietaria, conectar y confiar en el iPhone, y activar Developer Mode si se solicita. Para que funcione sin computadora, editar el esquema Run → Build Configuration → Release antes de instalar. Una compilación para Simulator no se puede instalar en un iPhone físico.

La firma gratuita Personal Team es para pruebas y tiene limitaciones/renovaciones. TestFlight/App Store requieren configurar distribución con la cuenta correspondiente. No se contrataron servicios ni se creó una firma con una identidad ajena.

## Sincronización y cuentas (preparadas, pendientes de configuración)

1. Crear un proyecto Supabase propio y ejecutar `backend/001_native_sync.sql` en su editor SQL.
2. Crear los dos usuarios en Authentication. No se habilita registro público desde esta app.
3. Crear un registro en patria_business y agregar los UUID de ambos usuarios a patria_members con ese business_id desde el administrador SQL.
4. Copiar `.env.example` a `.env` y completar la URL, clave pública anon/publishable y business ID. Nunca poner una clave service_role en la app.
5. Recompilar para incluir esas variables. Aparecerá el formulario de acceso.
6. Verificar acceso autorizado y rechazado, uso simultáneo, pérdida de conexión y cierre/reapertura en dos dispositivos reales antes de producción. El usuario debe esperar la sincronización antes de cerrar sesión.

Las escrituras usan CAS por versión y comandos idempotentes; RLS restringe cada negocio a sus miembros. Esta integración no ha sido desplegada ni validada contra un proyecto real. Es una base inicial, no un backend de WhatsApp.

## WhatsApp (etapa posterior)

Integrar del lado del servidor la API oficial de Meta, plantillas aprobadas y un registro transaccional de envíos con claves únicas y reconciliación de resultados. Revisar precios y consentimiento al activar. Nunca incluir tokens de Meta en el teléfono. El botón de entrega actual solo genera registros simulados y no transmite mensajes reales.

## Notas de mantenimiento

Se mantiene SDK 55 por compatibilidad con Xcode 26.2 disponible. npm audit informa avisos transitivos de herramientas de compilación; revisar y actualizar SDK/Xcode antes de una publicación en tiendas. No ejecutar audit fix --force sin comprobar la compatibilidad nativa. No usar Expo Go: SQLCipher requiere este binario personalizado.


## Actualización 1.0.1 — Patria Delivery y seguimiento por entrega

El nombre visible es Patria Delivery, también en Android/iOS y en las plantillas nuevas. La misma firma y com.patria.delivery permiten actualizar la versión anterior conservando el almacenamiento. Las plantillas por defecto previas migran; los textos personalizados y mensajes históricos se conservan.

Al iniciar una jornada se crea un seguimiento para el primer cliente con consentimiento. Su aviso incluye una llegada aproximada de 15 minutos. El siguiente recibe el aviso de que tiene una entrega delante, sin acceso al seguimiento del cliente actual. Al entregar, omitir, cancelar, reprogramar o cambiar el primer cliente se cierra la sesión anterior y se abre otra independiente. Un enlace cerrado nunca se reactiva. Si se vuelve a un cliente por un cambio de orden, se genera un único aviso de cambio con una nueva sesión. Los reintentos no reenvían un seguimiento que ya terminó.

### Lo disponible en este APK

La automatización y la vista del cliente se pueden probar con datos ficticios: iniciar reparto, abrir «Ver vista del cliente», «Simular avance», marcar entregado y comprobar desde Mensajes que la vista anterior está cerrada. El APK distribuido NO tiene cuentas/configuración de servidor y NO captura ni transmite GPS real. WhatsApp sigue simulado.

### Activación posterior del GPS y visor del cliente

1. Configurar Supabase/Auth como arriba y aplicar ambas migraciones SQL, en orden. Las tablas de seguimiento usan RLS; el acceso anónimo solo dispone de la función limitada por token.
2. En `backend/public/index.html`, sustituir __SUPABASE_URL__ y __SUPABASE_ANON_KEY__ por valores públicos del proyecto, y alojar esa página en HTTPS. No usar service_role. El token va en el fragmento URL y la página no transmite ese token al mapa externo.
3. Completar EXPO_PUBLIC_TRACKING_VIEWER_URL y EXPO_PUBLIC_TRACKING_ENABLED=true. Recompilar. Solo entonces una jornada real, en una cuenta configurada, pide permisos al pulsar Iniciar reparto.
4. Probar permisos concedidos/denegados, Waze en primer plano, teléfono bloqueado, reinicio, ahorro de batería y dos dispositivos físicos. El APK no ha sido validado en esas condiciones. Cada sistema puede suspender una app terminada; el cliente verá ubicación no actualizada.
5. Conectar posteriormente un emisor WhatsApp en el servidor. Debe usar el token del registro `patria_tracking` correspondiente a la entrega actual en el texto [seguimiento], después de obtener una primera posición reciente, y un outbox idempotente por entrega/etapa/sesión. El emisor y webhook están implementados en backend/functions, con bandeja de salida en la migración 003; NO están desplegados ni activados. Ver backend/README.md para la configuración y las pruebas pendientes.

El SDK transmite posiciones al RPC autenticado, sin cola de puntos offline. Solo un dispositivo publica por sesión; otro miembro puede confirmar la entrega y el trigger revoca el token en la misma transacción. El cliente no recibe nombres, direcciones ni teléfonos de otros pedidos. El visor actualiza cada 10 segundos y oculta posiciones de más de 90 segundos. Si se confirma sin internet, el GPS se detiene localmente, pero el cierre remoto requiere sincronización; hasta entonces la última ubicación deja de mostrarse en un máximo de 90 segundos. No se puede prometer revocación remota instantánea sin conexión.

Las sesiones caducan en dos horas. Configurar limpieza periódica de filas antiguas antes de producción. La estimación de 15 minutos es texto orientativo, no un cálculo de tráfico ni una cuenta regresiva. El visor externo tiene español/hebreo/inglés. Requiere un enlace web de seguimiento propio; no intenta controlar el seguimiento nativo de WhatsApp.

Verificación: 37 pruebas automatizadas, incluida ejecución real de las migraciones y RPC en PostgreSQL local con PGlite, comprobando aislamiento, tokens, caducidad, pérdida de actualización, permisos y revocación. No equivalen a pruebas de GPS físico o de la integración Meta.

Actualización del servidor: se añadieron la cola transaccional de WhatsApp, el emisor de plantillas, la validación HMAC de callbacks y un programador inicialmente pausado. La app distribuida continúa en modo de prueba. El estado de instalación de Supabase y la vinculación oficial de WhatsApp Business son los siguientes pasos pendientes.
