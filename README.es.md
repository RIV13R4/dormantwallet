<div align="center">

# DormantWallet

**Analizador de wallets dormidas y rastreador de wallets para cadenas públicas**

Encuentra las wallets que nadie toca desde hace años, entiende cada una y sigue el dinero hasta su origen.

[English](README.md) · [Instalación](#instalación) · [Rastreador](#rastreador-de-wallets) · [Límites](#límites-que-no-se-van-a-quitar)

<img src="docs/images/overview.png" alt="Página de resumen con el número de wallets, su valor y los años en que se usaron por última vez" width="900">

</div>

## Qué hace

DormantWallet crea su propio índice de direcciones públicas, lee su saldo, calcula cuánto tiempo llevan quietas y las vigila por si se mueven. Todas las cifras salen de cadenas públicas. No hay nada simulado.

Está pensado para investigadores, equipos de cumplimiento y periodistas que necesitan examinar wallets antiguas o sospechosas y poder enseñar de dónde sale cada dato. La aplicación está en inglés.

| Módulo | Para qué sirve |
|---|---|
| **Overview y Wallet Radar** | Lo indexado, por red, año y tiempo sin movimiento |
| **Wallet Database** | Todas las wallets, con filtros por valor, antigüedad, clase, puntuación y último gasto. Exporta a CSV |
| **Deep Dormant y Ancient Wallets** | Las que llevan quietas más de 5 y más de 10 años |
| **Wallet Tracer** | Con quién ha tratado una wallet, de dónde salió su dinero y qué llama la atención |
| **ECDSA Signature Analysis** | Extrae todas las firmas de las transacciones de una wallet y comprueba la reutilización de nonce, valores débiles y anomalías |
| **Reactivation Alerts** | Avisa cuando una wallet dormida se mueve |
| **Vulnerability y Exposure Intelligence** | Fallos publicados de programas de wallets e incidentes documentados, con su fuente |
| **Recovery Lab** | Una página sin conexión para quien tiene una copia antigua suya: identifica el archivo, lo comprueba y explica cómo restaurarlo |

## Rastreador de wallets

Escribe una dirección y verás a la izquierda las wallets que le pagaron y a la derecha aquellas a las que pagó. Si le pides que retroceda varios pasos, abre sola los pagadores más grandes hasta llegar a monedas recién minadas, un exchange, un contrato o un punto sin salida.

<img src="docs/images/tracer.png" alt="Rastreador: gráfico de wallets conectadas con una dirección" width="900">

Debajo del dibujo queda todo por escrito:

- **De dónde salió el dinero**: qué parte de lo recibido lleva a cada origen, y por qué camino.
- **Qué se ha encontrado**: transferencias directas con direcciones de la lista de sanciones OFAC, dinero que solo pasa de largo, pagos a muchas direcciones a la vez, transacciones con forma de CoinJoin, años de silencio antes de un gasto y direcciones que firman juntas.
- **Todas las contrapartes y transferencias**, con fechas, importes, nombre cuando una fuente pública lo da y enlace a un explorador. Todo se puede descargar en CSV.
- **Tu título y tus notas** en cada investigación.

<img src="docs/images/tracer-findings.png" alt="Origen del dinero y lista de hallazgos de una investigación" width="900">

Rastrea Bitcoin, Litecoin, Ethereum, TRON y Solana (solo SOL, y una muestra si el historial es largo). Polygon, BNB Chain y Dogecoin todavía no, porque ninguna de las fuentes gratuitas que usamos lista sus transferencias.

Son **pistas, no pruebas**. El método y lo que puede faltar están en [docs/tracer.md](docs/tracer.md) (en inglés).

## Instalación

Necesitas un ordenador con [Docker](https://docs.docker.com/get-docker/), unos 4 GB de memoria y espacio en disco para un índice que crece cada día.

```bash
git clone https://github.com/RIV13R4/dormantwallet.git
cd dormantwallet
docker compose up -d --build
```

Abre **http://localhost:3050** en Chrome, Edge o Firefox.

| Usuario | Contraseña |
|---|---|
| `admin` | `Dormant#Explorer26` |

Esa contraseña es pública: sirve solo para un primer vistazo, y la aplicación te lo recuerda hasta que la cambies.

```bash
docker compose exec -e DW_PASSWORD='tu contraseña' app npx tsx scripts/set-user.ts admin ADMIN
```

Las primeras wallets aparecen en minutos y el índice mejora con los días: las fuentes gratuitas van despacio a propósito. Los ajustes, la instalación sin Docker y la solución de problemas están en el [README en inglés](README.md#settings).

## Análisis de firmas ECDSA

Escribe una dirección y el módulo descarga todas sus transacciones salientes, extrae los valores `r` y `s` de cada firma y lanza un análisis en segundo plano. Cuando termina aparece un indicador en el menú.

<img src="docs/images/ecdsa.png" alt="Análisis ECDSA: lista de análisis anteriores con su estado" width="900">

Las comprobaciones buscan patrones que han llevado a la recuperación de claves privadas en incidentes documentados: reutilización de nonce (mismo `r` en dos transacciones, que hace la clave derivable por aritmética), firmas idénticas, nonces pequeños, el valor `r` con ceros iniciales y el antiguo formato con `s` alto de Bitcoin. Los resultados son **pistas, no pruebas**. No se necesita ninguna clave de API.

<img src="docs/images/ecdsa-eth.png" alt="Análisis ECDSA de una dirección Ethereum: 38 transacciones, 38 firmas, sin anomalías" width="900">

## Límites que no se van a quitar

- No prueba claves, no busca claves débiles en direcciones concretas, no adivina contraseñas ni reúne credenciales filtradas.
- No dice que una wallet antigua esté abandonada o sea vulnerable. Quieta no significa sin dueño.
- El rastreador no dice de quién es una dirección ni puntúa culpabilidad o riesgo. Un patrón puede tener una explicación normal.
- No estar en la lista de sanciones no exculpa a nadie. La lista es una copia comunitaria de la oficial.

Nada de esto es asesoramiento legal o financiero. Comprueba cada pista en la fuente original y respeta la ley de tu país sobre datos personales.

## Licencia

[MIT](LICENSE).
