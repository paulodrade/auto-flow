# Auto Flow: listing in Español (`es`)

Dashboard language: Spanish. Translation of the English listing in [../listing.md](../listing.md), with the
terms of `src/i18n/es.json`.

**Short description / summary** (from the package, `_locales/es/messages.json`; 94 of 132 characters):

> Ejecuta automáticamente pasos guardados de clic y relleno en las páginas que visitas a menudo.

**Detailed description:**

> Auto Flow guarda los pasos repetitivos que haces en las páginas que visitas a menudo y los repite por
> ti: cerrar un aviso de cookies, abrir el mismo menú, rellenar los mismos campos con los mismos valores.
>
> FLUJOS
> Un flujo es una lista de pasos guardada para una página. Cada paso hace clic en un elemento o rellena
> un campo con un valor, y encuentra el elemento con un selector CSS. Una página puede tener varios
> flujos, que se ejecutan de arriba abajo; arrástralos para cambiar el orden. Una dirección con * abarca
> varias páginas, por ejemplo un sitio entero.
>
> GRABAR, OBJETIVO, EDITAR
> • Grabar: haz los pasos tú mismo; cada clic se convierte en un paso de clic y cada campo editado en un
>   paso de relleno.
> • Objetivo: elige el elemento de un paso haciendo clic en él en la página.
> • Edita a mano el selector, el valor y el retraso de cualquier paso. Mensajes breves confirman lo
>   guardado o explican un error.
>
> EJECUTAR O EJECUCIÓN AUTOMÁTICA
> • Ejecutar lanza un flujo al momento, con una barra en la página que muestra cada paso, Pausar y
>   Detener. Si un elemento nunca aparece, la ejecución se pausa en ese paso y ofrece abrir el flujo para
>   corregirlo.
> • La Ejecución automática empieza desactivada. Actívala en un flujo y Chrome te pide permitir Auto Flow
>   en ese sitio; desde entonces el flujo se ejecuta solo al cargar la página, y también cuando una app de
>   una sola página pasa a esa dirección sin recargar. Se ejecuta un número limitado de veces seguidas,
>   así que nunca entra en bucle.
> • "Pausar todas las ejecuciones automáticas" las detiene todas a la vez.
>
> TUS DATOS SE QUEDAN CONTIGO
> • Los flujos se guardan en tu perfil de Chrome (y Chrome los sincroniza con tus otros dispositivos si
>   la sincronización está activada). No se envía nada al desarrollador ni a nadie; no hay analítica.
> • Los valores de relleno se cifran con una clave que Auto Flow crea al instalarse, o con una frase
>   secreta tuya (al menos 8 caracteres) definida en Configuración, donde puedes mostrarla y copiarla. La
>   clave se queda en este perfil de Chrome; otro perfil o dispositivo la pide una vez.
> • Los flujos cifrados con una clave que este perfil no tiene muestran un candado, Todos los registros
>   indica cuántos flujos de una página están bloqueados y el icono de la barra de herramientas muestra
>   "!" hasta que introduces la clave.
> • Auto Flow no tiene acceso a ningún sitio hasta que activas la Ejecución automática en él.
> • Exportar guarda todos tus flujos en un archivo cifrado con una frase secreta; Importar añade los
>   flujos de ese archivo sin cambiar los que ya tienes.
>
> DIEZ IDIOMAS
> English, 简体中文, हिन्दी, Español, Français, العربية, বাংলা, Português (Brasil), Русский y اردو.
> Auto Flow empieza en el idioma de tu navegador cuando es uno de estos; cámbialo en Configuración → Idioma.
>
> APP LOCAL OPCIONAL
> Una pequeña app local (consulta el README del proyecto) permite que los perfiles de Chrome de un
> ordenador compartan los mismos flujos. Mientras Auto Flow está abierto en otro perfil, se entera de un
> cambio al momento y pide la clave cuando los flujos compartidos la necesitan.
>
> Código abierto (MIT): https://github.com/paulodrade/auto-flow
