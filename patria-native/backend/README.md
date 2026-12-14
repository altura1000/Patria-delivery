# Servidor de Patria Delivery

Preparado y probado localmente; NO desplegado ni conectado a Meta. La instalación Android entregada sigue en modo de prueba. No se han enviado mensajes reales.

## Despliegue

1. Conectar el proyecto Supabase de la propietaria. Ejecutar las migraciones 001, 002 y 003 en orden. Crear usuarios, negocio y membresías. No ejecutar cambios sobre un proyecto ajeno o compartido sin identificarlo.
2. Publicar `public/index.html` por HTTPS con URL y clave pública de Supabase. Establecer esa URL en el cliente y en PATRIA_TRACKING_VIEWER_URL. El token viaja en el fragmento del enlace.
3. Vincular WhatsApp Business mediante un flujo oficial compatible con la app existente. La propietaria confirmó que usa WhatsApp Business. Revisar la opción de coexistencia del proveedor autorizado; no eliminar la cuenta ni migrar el número sin una decisión expresa. La app móvil por sí sola no habilita la API.
4. Configurar las variables de `server.env.example` exclusivamente como secretos del servidor. SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los proporciona el entorno de funciones. El secreto de despacho debe ser aleatorio y largo. Guardarlo también en Vault para el programador, sin incluirlo en el teléfono ni Git.
5. Desplegar `functions/whatsapp-dispatch` y `functions/whatsapp-webhook`, incluyendo `_shared`. Aplicar `config.toml`. Aunque se desactiva la validación JWT del gateway, el primero exige el secreto del programador y el segundo verifica la firma HMAC de Meta sobre el cuerpo original.
6. Configurar el callback de Meta en `/functions/v1/whatsapp-webhook`, su verify token y la suscripción a mensajes/status. Verificar las plantillas aprobadas y los idiomas exactos de la cuenta.
7. Con autorización para una prueba real, configurar WHATSAPP_SEND_MODE=test y WHATSAPP_TEST_NUMBERS con el número elegido por la propietaria. Habilitar patria_messaging_settings para ese negocio. El modo de prueba del servidor envía mensajes REALES exclusivamente a esa lista; es distinto del demo local sin red.
8. Probar primero con un solo destinatario autorizado, permisos GPS y bloqueo de pantalla. El aviso en camino espera una posición reciente. Comprobar el cierre desde el segundo teléfono y desde el enlace público. Consultar patria_whatsapp_outbox para aceptación, entrega y lectura. Un HTTP 200 de Meta no equivale a entrega al cliente.
9. El archivo 004 instala el programador cada 10 segundos, inicialmente pausado. Requiere pg_cron, pg_net y Vault; no se ejecutó localmente ni se validó contra un servicio desplegado. Activarlo únicamente después de configurar los secretos y la prueba autorizada. Dejar WHATSAPP_SEND_MODE=disabled y settings.enabled=false hasta entonces.
10. El móvil ya consulta la bandeja de salida cada 7 segundos en primer plano, muestra estados reales y permite reintentos únicamente de fallos confirmados; conserva los controles ficticios solo en demo. Antes de producción, verificar estos estados contra el servidor y recompilar el móvil con sus valores públicos de servidor. Revisar costos de Meta/proveedor antes de cualquier cambio a WHATSAPP_SEND_MODE=live.

## Reglas de envío

El trigger crea una única fila por negocio/entrega/etapa/sesión. Los días demo, falta de consentimiento y mensajes históricos no crean envíos. `way` solo corresponde al primer pendiente con una sesión activa, `next` al segundo pendiente, y `done` a una entrega completada. Antes del POST a Meta se vuelven a comprobar consentimiento, teléfono y pertinencia. Los avisos que quedaron atrasados se cancelan. Una entrega puede cambiar entre esa última comprobación y el POST; el enlace anterior ya estará revocado y no expondrá la ubicación posterior.

La fila se reclama bajo bloqueo antes de contactar Meta. Los timeouts, errores 5xx y procesos interrumpidos se marcan `unknown` y no se reenvían automáticamente: no existe una transacción atómica entre PostgreSQL y Meta. El callback puede resolver un resultado incierto con el identificador del intento. Los reintentos explícitos se permiten solo tras un rechazo confirmado y si el aviso sigue vigente. Cada intento tiene una correlación nueva; callbacks antiguos no modifican el intento nuevo. Las confirmaciones fuera de orden no degradan un mensaje entregado/leído.

Los secretos de Meta permanecen en el servidor. El navegador público solo obtiene posición, precisión, última actualización y estimación de una sesión válida. No recibe teléfonos, nombres ni el resto del recorrido. Se ocultan posiciones con más de 90 segundos. El seguimiento caduca a las dos horas. Sin internet la revocación remota espera sincronización; el teléfono deja de publicar y la ubicación caduca por falta de actualización.

## Plantillas que se deben presentar a aprobación

Son borradores; no se han presentado ni aprobado. Usar categoría Utility si Meta acepta el contenido. Los nombres indicados deben tener versiones en es, he y en_US, con parámetros posicionales BODY:

| Plantilla | Parámetros |
| --- | --- |
| patria_en_camino_v1 | 1 nombre, 2 minutos aproximados (15), 3 URL privada de seguimiento |
| patria_siguiente_v1 | 1 nombre |
| patria_entregado_v1 | 1 nombre |

ES en camino: «Hola, {{1}}. Estamos en camino con tu pedido de Patria Delivery. Llegaremos en unos {{2}} minutos aproximadamente. Podés ver nuestra ubicación hasta la entrega aquí: {{3}}».
ES siguiente: «Hola, {{1}}. Tenemos una entrega antes que la tuya. Te avisaremos cuando estemos en camino con tu pedido de Patria Delivery».
ES entregado: «Hola, {{1}}. Tu pedido de Patria Delivery fue entregado. Muchas gracias por elegirnos».

HE en camino: «שלום {{1}}, אנחנו בדרך עם ההזמנה שלך מ־Patria Delivery. נגיע בעוד כ־{{2}} דקות. אפשר לעקוב אחרי המיקום שלנו עד למסירה כאן: {{3}}».
HE siguiente: «שלום {{1}}, יש לנו עוד משלוח אחד לפני שלך. נעדכן כשנצא אליך עם ההזמנה מ־Patria Delivery».
HE entregado: «שלום {{1}}, ההזמנה שלך מ־Patria Delivery נמסרה. תודה שבחרת בנו».

EN en camino: «Hi {{1}}, we are on our way with your Patria Delivery order. We expect to arrive in about {{2}} minutes. Follow our location until delivery here: {{3}}».
EN siguiente: «Hi {{1}}, we have one delivery before yours. We will let you know when we are on our way with your Patria Delivery order».
EN entregado: «Hi {{1}}, your Patria Delivery order has been delivered. Thank you for choosing us».

Los 15 minutos son orientativos, no un cálculo de tráfico. Los textos editados localmente en la app no sustituyen una plantilla aprobada en Meta; los cambios de plantilla deben aprobarse antes de usarse en producción.

## Verificación y fuentes

37 pruebas automatizadas: PostgreSQL local/PGlite para migraciones, permisos, tokens y bandeja de salida; fetch simulado para el transporte; firmas HMAC reales para callbacks. No hubo llamadas de envío a Meta. Falta validar el despliegue, pg_cron/pg_net, las cuentas reales y GPS en teléfonos físicos.

Documentación consultada:
- [API de mensajes de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/message-api)
- [Vinculación de la app WhatsApp Business](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)
- [Verificación del webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint)
- [Programar funciones Supabase](https://supabase.com/docs/guides/functions/schedule-functions)
