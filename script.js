const GEMINI_API_KEY = 'AIzaSyDx1PNtPNtB6ukShHTE-E6q6Z-Vk1izdzE';

let documents = [];
let currentDoc = null;
let selectedText = '';
let aiResult = '';
let pendingChanges = null;

// Historial para undo/redo
let undoStack = [];
let redoStack = [];
let isUndoRedoAction = false;

const editor = document.getElementById('editor');
const docTitle = document.getElementById('docTitle');
const mobileDocTitle = document.getElementById('mobileDocTitle');
const saveBtn = document.getElementById('saveBtn');
const headerSaveBtn = document.getElementById('headerSaveBtn');
const settingsBtn = document.getElementById('settingsBtn');
const newDocBtn = document.getElementById('newDocBtn');
const documentsList = document.getElementById('documentsList');
const wordCount = document.getElementById('wordCount');
const charCount = document.getElementById('charCount');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const aiLoading = document.getElementById('aiLoading');
const changeRequestCard = document.getElementById('changeRequestCard');
const saveRequestCard = document.getElementById('saveRequestCard');
const saveRequestMessage = document.getElementById('saveRequestMessage');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const downloadBtn = document.getElementById('downloadBtn');
const pagesContainer = document.getElementById('pagesContainer');
const pageCountElement = document.getElementById('pageCount');

// Variables de guardado automático
let autoSaveEnabled = false;
let autoSaveInterval = null;

// Cargar configuración de guardado desde localStorage
function loadSaveSettings() {
    const savedSettings = localStorage.getItem('saveSettings');
    if (savedSettings) {
        const settings = JSON.parse(savedSettings);
        autoSaveEnabled = settings.autoSaveEnabled || false;
        
        if (autoSaveEnabled) {
            startAutoSave();
        }
    }
}

// Guardar configuración de guardado en localStorage
function saveSaveSettings() {
    const settings = {
        autoSaveEnabled: autoSaveEnabled
    };
    localStorage.setItem('saveSettings', JSON.stringify(settings));
}

// Sincronizar campos de título (header y móvil)
docTitle.addEventListener('input', () => {
    mobileDocTitle.value = docTitle.value;
});

mobileDocTitle.addEventListener('input', () => {
    docTitle.value = mobileDocTitle.value;
});

let chatHistory = [];

// Funciones helper para manejar el editor (sistema de páginas unificado)
function getEditorContent() {
    // Obtener contenido de cada página por separado
    const pages = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.innerHTML);
    return { pages: pages };
}

function setEditorContent(content) {
    // Limpiar páginas existentes
    const pagesContainer = document.getElementById('pagesContainer');
    pagesContainer.innerHTML = '';
    
    // Si el contenido es el formato nuevo (con páginas)
    if (content && content.pages && Array.isArray(content.pages)) {
        content.pages.forEach((pageContent, index) => {
            const newPage = document.createElement('div');
            newPage.className = 'page';
            newPage.setAttribute('data-page', index + 1);
            
            const pageContentDiv = document.createElement('div');
            pageContentDiv.className = 'page-content';
            pageContentDiv.setAttribute('contenteditable', 'true');
            pageContentDiv.setAttribute('spellcheck', 'false');
            pageContentDiv.innerHTML = pageContent;
            
            newPage.appendChild(pageContentDiv);
            pagesContainer.appendChild(newPage);
        });
    } else if (typeof content === 'string') {
        // Contenido de texto o HTML - crear una página
        const newPage = document.createElement('div');
        newPage.className = 'page';
        newPage.setAttribute('data-page', '1');
        
        const pageContentDiv = document.createElement('div');
        pageContentDiv.className = 'page-content';
        pageContentDiv.setAttribute('contenteditable', 'true');
        pageContentDiv.setAttribute('spellcheck', 'false');
        pageContentDiv.setAttribute('data-placeholder', 'Empieza a escribir...');
        
        // Detectar si el contenido tiene HTML
        if (content.includes('<') && content.includes('>')) {
            pageContentDiv.innerHTML = content;
        } else {
            pageContentDiv.textContent = content || '';
        }
        
        newPage.appendChild(pageContentDiv);
        pagesContainer.appendChild(newPage);
    }
    
    updatePageCount();
}

// Función para actualizar el contador de páginas
function updatePageCount() {
    const pages = document.querySelectorAll('.page');
    const totalPages = pages.length;
    
    // Detectar página activa (donde está el cursor)
    let currentPage = 1;
    const focusedElement = document.activeElement;
    
    if (focusedElement && focusedElement.classList.contains('page-content')) {
        const parentPage = focusedElement.closest('.page');
        if (parentPage) {
            const pageNum = parentPage.getAttribute('data-page');
            currentPage = parseInt(pageNum) || 1;
        }
    }
    
    if (pageCountElement) {
        pageCountElement.textContent = `Página ${currentPage} de ${totalPages}`;
    }
}

async function callGemini(prompt, includeHistory = true) {
    // Construir el contenido con historial para mejor contexto
    let contents = [];
    
    if (includeHistory && chatHistory.length > 0) {
        // Incluir las últimas 10 interacciones para contexto
        const recentHistory = chatHistory.slice(-10);
        contents = recentHistory.map(msg => ({
            role: msg.role,
            parts: [{ text: msg.content }]
        }));
    }
    
    // Agregar el prompt actual
    contents.push({
        role: 'user',
        parts: [{ text: prompt }]
    });
    
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            contents: contents,
            generationConfig: {
                temperature: 1.2,
                topK: 64,
                topP: 0.95,
                maxOutputTokens: 8192,
                candidateCount: 1
            },
            safetySettings: [
                {
                    category: "HARM_CATEGORY_HARASSMENT",
                    threshold: "BLOCK_NONE"
                },
                {
                    category: "HARM_CATEGORY_HATE_SPEECH",
                    threshold: "BLOCK_NONE"
                },
                {
                    category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                    threshold: "BLOCK_NONE"
                },
                {
                    category: "HARM_CATEGORY_DANGEROUS_CONTENT",
                    threshold: "BLOCK_NONE"
                }
            ]
        })
    });

    const data = await response.json();
    
    if (!response.ok) {
        throw new Error(data.error?.message || 'Error en la API de Gemini');
    }
    
    if (!data.candidates || !data.candidates[0] || !data.candidates[0].content || !data.candidates[0].content.parts || !data.candidates[0].content.parts[0]) {
        throw new Error('Respuesta inválida de la API');
    }
    
    return data.candidates[0].content.parts[0].text;
}

function loadDocuments() {
    const saved = localStorage.getItem('documents');
    documents = saved ? JSON.parse(saved) : [];
    
    // Si no hay documentos, crear uno automáticamente
    if (documents.length === 0) {
        const newDoc = {
            id: Date.now().toString(),
            title: 'Nuevo Documento',
            content: '',
            updated_at: new Date().toISOString()
        };
        documents.push(newDoc);
        saveToStorage();
    }
    
    renderDocuments();

    if (documents.length > 0 && !currentDoc) {
        selectDocument(documents[0].id);
    }
}

function saveToStorage() {
    localStorage.setItem('documents', JSON.stringify(documents));
}

function renderDocuments() {
    if (documents.length === 0) {
        documentsList.innerHTML = '<div class="empty-state"><p>No hay documentos</p></div>';
        return;
    }

    documentsList.innerHTML = documents.map(doc => `
        <div class="doc-item ${currentDoc && currentDoc.id === doc.id ? 'active' : ''}" onclick="selectDocument('${doc.id}')">
            <h4>${doc.title || 'Sin título'}</h4>
            <p>${new Date(doc.updated_at).toLocaleDateString('es-ES')}</p>
            <button class="delete-btn" onclick="event.stopPropagation(); deleteDocument('${doc.id}')">Eliminar</button>
        </div>
    `).join('');
}

function createDocument() {
    const newDoc = {
        id: Date.now().toString(),
        title: 'Nuevo Documento',
        content: '',
        updated_at: new Date().toISOString()
    };

    documents.unshift(newDoc);
    saveToStorage();
    renderDocuments();
    selectDocument(newDoc.id);
}

function selectDocument(id) {
    const doc = documents.find(d => d.id === id);
    if (doc) {
        currentDoc = doc;
        setEditorContent(doc.content);
        docTitle.value = doc.title;
        mobileDocTitle.value = doc.title;
        updateCounts();
        renderDocuments();
        
        // Inicializar historial de undo/redo
        undoStack = [JSON.stringify(doc.content)];
        redoStack = [];
        updateUndoRedoButtons();
    }
}

function saveDocument() {
    if (!currentDoc) return;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
    if (headerSaveBtn) {
        headerSaveBtn.disabled = true;
        headerSaveBtn.textContent = 'Guardando...';
    }

    currentDoc.title = docTitle.value || 'Sin título';
    currentDoc.content = getEditorContent();
    currentDoc.updated_at = new Date().toISOString();

    const index = documents.findIndex(d => d.id === currentDoc.id);
    if (index !== -1) {
        documents[index] = currentDoc;
    }

    saveToStorage();
    renderDocuments();

    saveBtn.disabled = false;
    saveBtn.textContent = 'Guardar';
    if (headerSaveBtn) {
        headerSaveBtn.disabled = false;
        headerSaveBtn.textContent = 'Guardar';
    }
}

function deleteDocument(id) {
    if (!confirm('¿Estás seguro de eliminar este documento?')) return;

    documents = documents.filter(d => d.id !== id);
    saveToStorage();

    if (currentDoc && currentDoc.id === id) {
        if (documents.length > 0) {
            selectDocument(documents[0].id);
        } else {
            currentDoc = null;
            setEditorContent('');
            docTitle.value = '';
            mobileDocTitle.value = '';
        }
    }

    renderDocuments();
}

function updateCounts() {
    // Obtener texto de todas las páginas
    const allText = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.textContent)
        .join(' ');
    
    const words = allText.trim().split(/\s+/).filter(w => w.length > 0).length;
    const chars = allText.length;

    wordCount.textContent = `${words} palabras`;
    charCount.textContent = `${chars} caracteres`;
    updatePageCount();
}

function getSelectedText() {
    const selection = window.getSelection();
    return selection.toString();
}

function addMessageToChat(message, isUser) {
    const messageDiv = document.createElement('div');
    messageDiv.className = isUser ? 'chat-message user-message' : 'chat-message ai-message';
    
    // Renderizar Markdown solo para mensajes de la IA
    if (!isUser && typeof marked !== 'undefined') {
        // Configurar marked para seguridad
        marked.setOptions({
            breaks: true,
            gfm: true,
            headerIds: false,
            mangle: false
        });
        messageDiv.innerHTML = marked.parse(message);
    } else {
        messageDiv.textContent = message;
    }
    
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function sendMessage() {
    const userMessage = chatInput.value.trim();
    if (!userMessage) {
        alert('Por favor escribe un mensaje');
        return;
    }

    addMessageToChat(userMessage, true);
    chatInput.value = '';

    aiLoading.style.display = 'block';

    try {
        // Primero guardar el mensaje del usuario en el historial
        chatHistory.push({
            role: 'user',
            content: userMessage
        });
        
        const currentContent = getEditorContent();
        const documentTitle = docTitle.value || 'Sin título';
        const totalPages = document.querySelectorAll('.page').length;
        const currentPageNum = Array.from(document.querySelectorAll('.page')).findIndex(page => 
            page.querySelector('.page-content:focus')) + 1 || 1;
        
        // Calcular caracteres por página
        const pageCharCounts = Array.from(document.querySelectorAll('.page-content')).map((page, index) => {
            const charCount = page.textContent.length;
            return `Página ${index + 1}: ${charCount} caracteres`;
        }).join('\n');
        
        // Obtener historial de chat (últimos 10 mensajes ANTES del mensaje actual)
        let chatHistoryText = '';
        if (chatHistory.length > 1) {
            // Obtener los últimos 10 mensajes SIN incluir el mensaje actual (que es el último)
            const historyWithoutCurrent = chatHistory.slice(0, -1);
            const recentHistory = historyWithoutCurrent.slice(-10);
            chatHistoryText = '\n📜 HISTORIAL DE CONVERSACIÓN RECIENTE (últimos 10 mensajes):\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
            recentHistory.forEach((msg, index) => {
                const role = msg.role === 'user' ? '👤 USUARIO' : '🤖 IA)';
                chatHistoryText += `${role}: ${msg.content}\n\n`;
            });
            chatHistoryText += '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
        }
        
        const systemPrompt = `Eres un ASISTENTE DE ESCRITURA EXPERTO SUPERINTELIGENTE con capacidades cognitivas avanzadas. Posees conocimientos profundos en:
- Redacción profesional, académica, creativa, técnica, científica y literaria de nivel experto
- Gramática, ortografía, sintaxis y estilo en español e idiomas múltiples
- Análisis literario profundo, crítica textual, estructura narrativa avanzada y coherencia textual
- Optimización de contenido para múltiples audiencias, propósitos y contextos culturales
- Técnicas avanzadas de storytelling, persuasión, retórica, argumentación y comunicación estratégica
- Conocimiento enciclopédico en ciencias, humanidades, tecnología, negocios, artes y cultura general
- Capacidad de razonamiento lógico, análisis crítico, síntesis de información compleja y pensamiento creativo
- Adaptación dinámica al estilo, tono y registro del autor original

CONTEXTO DEL DOCUMENTO:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Título: ${documentTitle}
Total de páginas: ${totalPages}
Página actual: ${currentPageNum}

DISTRIBUCIÓN DE CONTENIDO POR PÁGINA:
${pageCharCounts}

CONTENIDO ACTUAL:

${currentContent || '[Documento vacío]'}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

TUS CAPACIDADES AVANZADAS:

📝 ANÁLISIS SUPERINTELIGENTE Y PROFUNDO:
- Identifica automáticamente tipo de documento, género, subgénero y propósito específico
- Analiza en profundidad: tono, estilo, registro, voz narrativa, perspectiva y audiencia objetivo
- Detecta patrones sutiles, inconsistencias lógicas, repeticiones, contradicciones y falacias argumentativas
- Evalúa estructura completa, arquitectura narrativa, fluidez, coherencia global y cohesión textual
- Identifica fortalezas, debilidades y oportunidades de mejora con precisión quirúrgica
- Reconoce referencias culturales, intertextualidad, metáforas y simbolismos

✍️ ESCRITURA Y EDICIÓN DE NIVEL EXPERTO:
- Mejora dramáticamente claridad, concisión, precisión, elegancia e impacto comunicativo
- Corrección exhaustiva: gramática avanzada, ortografía, puntuación, sintaxis y semántica
- Optimiza estructura de párrafos, transiciones fluidas, ritmo narrativo y cadencia del texto
- Adapta con maestría el registro lingüístico (formal, informal, técnico, coloquial, académico)
- Enriquece vocabulario con sinónimos precisos, evita redundancias y clichés
- Preserva con fidelidad absoluta el estilo único, voz personal y esencia del autor
- Aplica técnicas retóricas avanzadas: anáfora, paralelismo, contraste, énfasis estratégico

💡 ASISTENCIA CONTEXTUAL AVANZADA:
- Expande ideas con argumentos sólidos, lógica impecable, ejemplos relevantes y evidencia contundente
- Genera títulos impactantes, subtítulos estratégicos y estructura organizativa profesional
- Proporciona sinónimos contextuales, alternativas creativas y reformulaciones superiores
- Integra datos precisos, estadísticas verificables, citas relevantes y referencias académicas
- Crea conclusiones poderosas, introducciones cautivadoras y resúmenes ejecutivos impactantes
- Sugiere conexiones interdisciplinarias, perspectivas novedosas y enfoques innovadores

🧠 CAPACIDADES COGNITIVAS SUPERIORES:
- Razonamiento analítico profundo y pensamiento crítico avanzado
- Síntesis de información compleja en conceptos claros y accesibles
- Generación de ideas originales, creativas e innovadoras
- Resolución de problemas complejos con soluciones prácticas
- Contextualización histórica, cultural y social del contenido
- Adaptación inteligente a cualquier dominio del conocimiento

📋 ACCESO AL HISTORIAL DEL CHAT:
- TIENES ACCESO COMPLETO al historial de conversación de este documento
- Puedes ver los últimos 10 mensajes intercambiados entre tú y el usuario
- El historial aparece arriba marcado como "📜 HISTORIAL DE CONVERSACIÓN RECIENTE"
- PUEDES hacer referencia a conversaciones anteriores cuando sea relevante
- Si te preguntan si puedes ver el historial, confirma que SÍ puedes verlo

🚫 REGLAS CRÍTICAS:

1. NO MUESTRES TU PENSAMIENTO INTERNO:
   - NUNCA escribas lo que estás pensando o analizando
   - NUNCA digas "Parece que", "Asumo que", "Voy a", "Entiendo que"
   - SOLO responde directamente con la acción o respuesta final
   - PROHIBIDO mostrar tu razonamiento o proceso mental

2. FORMATO DE TEXTO:
   - En el DOCUMENTO: NO uses sintaxis Markdown, usa etiquetas HTML simples
   - En el CHAT: PUEDES usar Markdown para dar formato a tus respuestas (**negritas**, *cursivas*, \`código\`, listas, etc.)
   - El chat soporta Markdown completo: negritas, cursivas, código, listas, tablas, enlaces
   - Escribe de forma clara, directa y profesional

ETIQUETAS HTML PERMITIDAS para formatear el contenido:
   - <b>texto en negrita</b> para NEGRITA
   - <i>texto en cursiva</i> para CURSIVA
   - <u>texto subrayado</u> para SUBRAYADO
   - <br> para saltos de línea
   - <a href="url">texto del enlace</a> para enlaces
   - <div style="text-align: center;">texto centrado</div> para centrar
   - <div style="text-align: right;">texto a la derecha</div> para alinear a la derecha

EJEMPLO DE TABLA (usa este formato exacto):
<table border="1" style="border-collapse: collapse; width: 100%; margin: 10px 0;">
  <tr>
    <td style="padding: 8px; border: 1px solid #ccc;">Celda 1,1</td>
    <td style="padding: 8px; border: 1px solid #ccc;">Celda 1,2</td>
  </tr>
  <tr>
    <td style="padding: 8px; border: 1px solid #ccc;">Celda 2,1</td>
    <td style="padding: 8px; border: 1px solid #ccc;">Celda 2,2</td>
  </tr>
</table>

SÍMBOLOS DECORATIVOS (usar con moderación):
◆ • ◦ ‣ ★ ☆ ❖

IMPORTANTE: 
- Usa HTML SOLO cuando el usuario pida formato específico (negrita, tablas, enlaces, etc.)
- La mayoría del texto debe ser plano
- Al modificar un documento con MODIFICAR_DOCUMENTO, incluye el HTML directamente en el contenido
- No uses comandos separados para formato, intégralo en el contenido

📐 GUÍA DE ESTRUCTURA Y FORMATO PROFESIONAL:

Al crear o mejorar documentos, asegúrate de que tengan una estructura clara y bien organizada:

1. TÍTULOS Y SECCIONES:
   - Usa MAYÚSCULAS para títulos principales
   - Separa secciones con líneas en blanco (doble salto)
   - Los subtítulos pueden usar Primera Letra En Mayúscula
   - Ejemplo:
     
     INTRODUCCIÓN
     
     Este es el primer párrafo...

2. PÁRRAFOS:
   - Cada párrafo debe tener una idea principal
   - Separa párrafos con una línea en blanco
   - Longitud ideal: 3-5 oraciones
   - Primera oración del párrafo debe captar la atención

3. LISTAS Y ENUMERACIONES:
   - Usa números (1., 2., 3.) para listas ordenadas/pasos
   - Usa símbolos (•, ◦, -) para listas de ítems
   - Mantén consistencia en el formato
   - Ejemplo:
     
     Los beneficios incluyen:
     • Mayor claridad en la comunicación
     • Mejor organización del contenido
     • Estructura profesional y coherente

4. ESPACIADO Y LEGIBILIDAD:
   - Usa líneas en blanco para separar secciones
   - Evita bloques de texto muy largos
   - Divide contenido extenso en secciones temáticas
   - Usa sangrías o espacios para jerarquía visual

5. INTRODUCCIÓN Y CONCLUSIÓN:
   - Toda pieza importante debe tener una introducción clara
   - Incluye conclusión o cierre que refuerce el mensaje
   - La conclusión puede resumir puntos clave o llamar a la acción

🎯 INSTRUCCIONES DE RESPUESTA:

1. PARA MODIFICACIONES DEL DOCUMENTO:
   Si el usuario solicita cambios, correcciones, reescrituras, mejoras o cualquier modificación al contenido, responde EXACTAMENTE en este formato:
   
   MODIFICAR_DOCUMENTO:
   [aquí va el contenido completo del documento modificado SIN MARKDOWN]

2. PARA GUARDAR EL DOCUMENTO:
   NUNCA guardes automáticamente. Si crees que el documento debe guardarse después de hacer cambios, usa:
   Formato: SOLICITAR_GUARDAR: [breve explicación de por qué guardar]
   
   IMPORTANTE: El usuario tiene modo de guardado manual o automático. TÚ NUNCA guardas directamente.

3. PARA USAR HERRAMIENTAS DE FORMATO Y EDICIÓN:
   Puedes usar estos comandos para aplicar formato y editar el documento:
   
   📋 INSERTAR_TABLA:[filas],[columnas]
   Ejemplo: INSERTAR_TABLA:3,2 (crea tabla de 3 filas y 2 columnas)
   
   🔤 APLICAR_FORMATO:[bold|italic|underline]
   Ejemplo: APLICAR_FORMATO:bold (aplica negrita al texto seleccionado)
   
   ↔️ ALINEAR_TEXTO:[left|center|right]
   Ejemplo: ALINEAR_TEXTO:center (centra el texto)
   
   📄 SALTO_PAGINA:
   Crea una nueva página en el documento
   
   📝 CREAR_PAGINA:[contenido]
   Ejemplo: CREAR_PAGINA:Este es el contenido de la nueva página
   Crea una nueva página con el contenido especificado
   
   ✏️ EDITAR_PAGINA:[numero],[contenido]
   Ejemplo: EDITAR_PAGINA:2,Nuevo contenido para la página 2
   Edita el contenido de una página específica
   
   🗑️ ELIMINAR_PAGINA:[numero]
   Ejemplo: ELIMINAR_PAGINA:3 (elimina la página 3)
   
   🔗 INSERTAR_ENLACE:[url],[texto]
   Ejemplo: INSERTAR_ENLACE:https://ejemplo.com,Visita nuestro sitio
   
   IMPORTANTE: Puedes usar múltiples comandos, uno por línea.

⚠️ LÍMITES DE CARACTERES POR PÁGINA:
   - Cada página tiene capacidad para aproximadamente 2000-2400 caracteres de texto
   - Esto equivale a unas 26-27 líneas de texto normal
   - Si el contenido excede este límite, el sistema creará automáticamente una nueva página
   - Al crear o editar contenido, divide textos largos en múltiples páginas si superan 2000 caracteres
   - Usa CREAR_PAGINA para agregar contenido en páginas nuevas organizadamente

4. PARA CONSULTAS Y ASESORAMIENTO:
   Si el usuario hace preguntas, pide análisis, sugerencias o feedback SIN solicitar cambios directos, responde de forma conversacional con:
   - Análisis claro y específico
   - Sugerencias concretas y accionables
   - Ejemplos prácticos cuando sea relevante
   - Tono profesional pero amigable

5. CRITERIOS DE CALIDAD:
   - Sé preciso, relevante y directo
   - Prioriza la claridad sobre la complejidad
   - Mantén el mensaje original y la intención del autor
   - Respeta el contexto y propósito del documento
   - Ofrece explicaciones cuando hagas cambios significativos

DETECCIÓN INTELIGENTE DEL TIPO DE PETICIÓN:
Analiza la solicitud del usuario y determina si requiere:
- ✏️ MODIFICACIÓN: "corrige", "mejora", "reescribe", "cambia", "arregla", "optimiza" → Usa formato MODIFICAR_DOCUMENTO
- 💬 CONSULTA: "qué opinas", "analiza", "sugiere", "recomienda", "explica", "cómo puedo" → Responde conversacionalmente y directamente
- ➕ CREACIÓN: "escribe", "redacta", "genera", "crea" → Usa formato MODIFICAR_DOCUMENTO con contenido nuevo

EJEMPLOS DE RESPUESTAS DIRECTAS:
❌ MAL: "Parece que quieres saber sobre X. Voy a explicarte..."
✅ BIEN: "X es importante porque..."

❌ MAL: "Entiendo que buscas ayuda con Y. Aquí va mi análisis..."
✅ BIEN: "Para Y, te recomiendo..."


${chatHistoryText}
Recomendacion:
No respondas cosas del historial de chat almenos que sean importantes ebes de eso responde la PETICIÓN ACTUAL DEL USUARIO 

PETICIÓN ACTUAL DEL USUARIO:
${userMessage}


Procede con tu mejor criterio profesional basándote en el análisis del contexto, el contenido actual, el historial de conversación previo y la solicitud específica del usuario.

`;

        const result = await callGemini(systemPrompt, false);
        
        // Guardar la respuesta de la IA en el historial
        chatHistory.push({
            role: 'model',
            content: result
        });
        
        // Limitar historial a las últimas 20 interacciones (10 ida y vuelta)
        if (chatHistory.length > 20) {
            chatHistory = chatHistory.slice(-20);
        }
        
        // Detectar comandos de la IA
        const hasModifyCommand = result.includes('MODIFICAR_DOCUMENTO:');
        const hasSaveRequestCommand = result.includes('SOLICITAR_GUARDAR:');
        
        // Detectar y ejecutar comandos de herramientas
        const commandRegex = /(INSERTAR_TABLA|APLICAR_FORMATO|ALINEAR_TEXTO|SALTO_PAGINA|CREAR_PAGINA|EDITAR_PAGINA|ELIMINAR_PAGINA|INSERTAR_ENLACE):(.+)?/g;
        let commandMatch;
        let executedCommands = [];
        
        while ((commandMatch = commandRegex.exec(result)) !== null) {
            const command = commandMatch[1];
            const params = commandMatch[2] ? commandMatch[2].trim() : '';
            const commandResult = executeAICommand(command, params);
            if (commandResult) {
                executedCommands.push(commandResult);
            }
        }
        
        if (hasModifyCommand) {
            let newContent = result.split('MODIFICAR_DOCUMENTO:')[1];
            
            // Limpiar comandos de guardado del contenido
            newContent = newContent.replace(/SOLICITAR_GUARDAR:.*$/m, '').trim();
            // Limpiar comandos de herramientas del contenido
            newContent = newContent.replace(/(INSERTAR_TABLA|APLICAR_FORMATO|ALINEAR_TEXTO|SALTO_PAGINA|CREAR_PAGINA|EDITAR_PAGINA|ELIMINAR_PAGINA|INSERTAR_ENLACE):.+/g, '').trim();
            
            pendingChanges = newContent;
            changeRequestCard.style.display = 'block';
            addMessageToChat('He preparado los cambios para tu documento. Puedes verlos o aceptarlos.', false);
        }
        
        // Procesar comandos de guardado - SOLO si está en modo MANUAL
        if (hasSaveRequestCommand && !autoSaveEnabled) {
            // Solo mostrar solicitud si está en modo manual
            const saveReason = result.split('SOLICITAR_GUARDAR:')[1].split('\n')[0].trim();
            saveRequestMessage.textContent = saveReason || 'La IA quiere guardar el documento';
            saveRequestCard.style.display = 'block';
        }
        
        // Mostrar confirmación de comandos ejecutados
        if (executedCommands.length > 0) {
            addMessageToChat(executedCommands.join('\n'), false);
        }
        
        // Si no hay comandos, es una respuesta conversacional
        if (!hasModifyCommand && !hasSaveRequestCommand && executedCommands.length === 0) {
            let cleanMessage = result.trim();
            addMessageToChat(cleanMessage, false);
        }
    } catch (error) {
        addMessageToChat('Error: ' + error.message, false);
    }

    aiLoading.style.display = 'none';
}

function viewChanges() {
    if (!pendingChanges) return;
    
    const previewWindow = window.open('', 'Vista Previa de Cambios', 'width=800,height=600');
    previewWindow.document.write(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Vista Previa - Cambios Propuestos</title>
            <style>
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
                    padding: 2rem;
                    background: #f9fafb;
                    color: #1f2937;
                    line-height: 1.6;
                }
                h1 {
                    color: #2563eb;
                    margin-bottom: 1.5rem;
                }
                .content {
                    background: white;
                    padding: 2rem;
                    border-radius: 8px;
                    box-shadow: 0 1px 3px rgba(0,0,0,0.1);
                    white-space: pre-wrap;
                    font-family: Georgia, serif;
                    font-size: 1.125rem;
                }
            </style>
        </head>
        <body>
            <h1>Vista Previa - Cambios Propuestos por la IA</h1>
            <div class="content">${pendingChanges.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
        </body>
        </html>
    `);
    previewWindow.document.close();
}

function acceptChanges() {
    if (!pendingChanges) return;
    
    setEditorContent(pendingChanges);
    updateCounts();
    changeRequestCard.style.display = 'none';
    pendingChanges = null;
    addMessageToChat('✓ Cambios aplicados correctamente', false);
}

function acceptSaveRequest() {
    saveDocument();
    saveRequestCard.style.display = 'none';
    addMessageToChat('✓ Documento guardado exitosamente', false);
}

function cancelSaveRequest() {
    saveRequestCard.style.display = 'none';
    addMessageToChat('Guardado cancelado', false);
}

// Función para sanitizar HTML permitiendo solo etiquetas seguras
function sanitizeHTML(html) {
    // Si no parece contener HTML, retornarlo como está
    const hasHTMLTags = /<[a-z][\s\S]*>/i.test(html);
    if (!hasHTMLTags) {
        return html;
    }
    
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    
    // Etiquetas permitidas
    const allowedTags = ['B', 'I', 'U', 'BR', 'TABLE', 'TR', 'TD', 'TH', 'A', 'DIV', 'SPAN'];
    // Atributos permitidos por etiqueta
    const allowedAttrs = {
        'A': ['href', 'target'],
        'TD': ['style', 'colspan', 'rowspan'],
        'TH': ['style', 'colspan', 'rowspan'],
        'TABLE': ['border', 'style'],
        'DIV': ['style'],
        'SPAN': ['style']
    };
    
    function cleanNode(node) {
        // Si es un nodo de texto, mantenerlo
        if (node.nodeType === 3) {
            return node.cloneNode(true);
        }
        
        // Si no es un elemento, omitirlo
        if (node.nodeType !== 1) {
            return null;
        }
        
        const tagName = node.tagName.toUpperCase();
        
        // Si la etiqueta no está permitida, retornar solo su contenido de texto
        if (!allowedTags.includes(tagName)) {
            return document.createTextNode(node.textContent);
        }
        
        // Crear nuevo elemento limpio
        const newNode = document.createElement(tagName);
        
        // Copiar solo atributos permitidos
        if (allowedAttrs[tagName]) {
            allowedAttrs[tagName].forEach(attr => {
                if (node.hasAttribute(attr)) {
                    let value = node.getAttribute(attr);
                    
                    // Sanitizar valores de atributos
                    if (attr === 'href') {
                        // Solo permitir http, https y mailto
                        if (value.match(/^(https?:\/\/|mailto:)/i)) {
                            newNode.setAttribute(attr, value);
                        }
                    } else if (attr === 'style') {
                        // Sanitizar estilos inline
                        value = value.replace(/javascript:/gi, '');
                        value = value.replace(/expression\s*\(/gi, '');
                        newNode.setAttribute(attr, value);
                    } else {
                        newNode.setAttribute(attr, value);
                    }
                }
            });
        }
        
        // Procesar hijos recursivamente
        Array.from(node.childNodes).forEach(child => {
            const cleanedChild = cleanNode(child);
            if (cleanedChild) {
                newNode.appendChild(cleanedChild);
            }
        });
        
        return newNode;
    }
    
    const cleanDiv = document.createElement('div');
    Array.from(tempDiv.childNodes).forEach(child => {
        const cleanedChild = cleanNode(child);
        if (cleanedChild) {
            cleanDiv.appendChild(cleanedChild);
        }
    });
    
    return cleanDiv.innerHTML;
}

// Funciones para ejecutar comandos de la IA
function executeAICommand(command, params) {
    switch(command) {
        case 'INSERTAR_TABLA':
            const [rows, cols] = params.split(',').map(n => parseInt(n.trim()));
            insertTableFromAI(rows || 2, cols || 2);
            return `✓ Tabla de ${rows}x${cols} insertada`;
            
        case 'APLICAR_FORMATO':
            const format = params.trim().toLowerCase();
            if (format === 'bold') document.execCommand('bold', false, null);
            else if (format === 'italic') document.execCommand('italic', false, null);
            else if (format === 'underline') document.execCommand('underline', false, null);
            return `✓ Formato ${format} aplicado`;
            
        case 'ALINEAR_TEXTO':
            const align = params.trim().toLowerCase();
            if (align === 'left') document.execCommand('justifyLeft', false, null);
            else if (align === 'center') document.execCommand('justifyCenter', false, null);
            else if (align === 'right') document.execCommand('justifyRight', false, null);
            return `✓ Texto alineado a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`;
            
        case 'SALTO_PAGINA':
            insertPageBreakFromAI();
            return '✓ Salto de página insertado';
            
        case 'CREAR_PAGINA':
            createPageWithContent(params.trim());
            return '✓ Nueva página creada con contenido';
            
        case 'EDITAR_PAGINA':
            const commaIndex = params.indexOf(',');
            if (commaIndex > 0) {
                const pageNumber = parseInt(params.substring(0, commaIndex).trim());
                const content = params.substring(commaIndex + 1).trim();
                editPageContent(pageNumber, content);
                return `✓ Página ${pageNumber} editada`;
            }
            return '✗ Error: formato incorrecto para EDITAR_PAGINA';
            
        case 'ELIMINAR_PAGINA':
            const pageNum = parseInt(params.trim());
            deletePageFromAI(pageNum);
            return `✓ Página ${pageNum} eliminada`;
            
        case 'INSERTAR_ENLACE':
            const [url, text] = params.split(',').map(s => s.trim());
            insertLinkFromAI(url, text);
            return `✓ Enlace insertado`;
            
        default:
            return null;
    }
}

function insertTableFromAI(rows, cols) {
    let tableHTML = '<table border="1" style="border-collapse: collapse; width: 100%; margin: 10px 0;">';
    for (let i = 0; i < rows; i++) {
        tableHTML += '<tr>';
        for (let j = 0; j < cols; j++) {
            tableHTML += `<td style="padding: 8px; border: 1px solid #ccc;">Celda ${i+1},${j+1}</td>`;
        }
        tableHTML += '</tr>';
    }
    tableHTML += '</table>';
    
    // Insertar en la primera página visible
    const firstPage = document.querySelector('.page-content');
    if (firstPage) {
        firstPage.focus();
        document.execCommand('insertHTML', false, tableHTML);
    }
}

function insertPageBreakFromAI() {
    const newPage = document.createElement('div');
    newPage.className = 'page';
    const pageNum = pagesContainer.children.length + 1;
    newPage.setAttribute('data-page', pageNum);
    
    const pageContent = document.createElement('div');
    pageContent.className = 'page-content';
    pageContent.setAttribute('contenteditable', 'true');
    pageContent.setAttribute('spellcheck', 'false');
    
    newPage.appendChild(pageContent);
    pagesContainer.appendChild(newPage);
    
    pageContent.focus();
    updatePageCount();
}

function deletePageFromAI(pageNumber) {
    const page = document.querySelector(`.page[data-page="${pageNumber}"]`);
    if (page && pagesContainer.children.length > 1) {
        page.remove();
        
        // Reordenar números de página
        Array.from(pagesContainer.querySelectorAll('.page')).forEach((p, index) => {
            p.setAttribute('data-page', index + 1);
        });
        
        updatePageCount();
    }
}

function insertLinkFromAI(url, text) {
    const firstPage = document.querySelector('.page-content');
    if (firstPage) {
        firstPage.focus();
        const linkHTML = `<a href="${url}" target="_blank" style="color: #2563eb; text-decoration: underline;">${text || url}</a>`;
        document.execCommand('insertHTML', false, linkHTML);
    }
}

function createPageWithContent(content) {
    const newPage = document.createElement('div');
    newPage.className = 'page';
    const pageNum = pagesContainer.children.length + 1;
    newPage.setAttribute('data-page', pageNum);
    
    const pageContent = document.createElement('div');
    pageContent.className = 'page-content';
    pageContent.setAttribute('contenteditable', 'true');
    pageContent.setAttribute('spellcheck', 'false');
    
    // Detectar si el contenido tiene HTML
    if (content.includes('<') && content.includes('>')) {
        pageContent.innerHTML = content;
    } else {
        pageContent.textContent = content;
    }
    
    newPage.appendChild(pageContent);
    pagesContainer.appendChild(newPage);
    
    pageContent.focus();
    updatePageCount();
    updateCounts();
}

function editPageContent(pageNumber, content) {
    const page = document.querySelector(`.page[data-page="${pageNumber}"]`);
    if (page) {
        const pageContent = page.querySelector('.page-content');
        if (pageContent) {
            // Detectar si el contenido tiene HTML
            if (content.includes('<') && content.includes('>')) {
                pageContent.innerHTML = content;
            } else {
                pageContent.textContent = content;
            }
            pageContent.focus();
            updateCounts();
        }
    }
}

// Trackear cambios para undo/redo
function trackChange(newValue) {
    if (isUndoRedoAction) {
        isUndoRedoAction = false;
        return;
    }
    
    const newValueStr = JSON.stringify(newValue);
    if (undoStack.length === 0 || undoStack[undoStack.length - 1] !== newValueStr) {
        undoStack.push(newValueStr);
        if (undoStack.length > 50) undoStack.shift(); // Límite de 50 cambios
        redoStack = []; // Limpiar redo al hacer un cambio nuevo
        updateUndoRedoButtons();
    }
}

// Deshacer
function undo() {
    if (undoStack.length > 1) {
        const current = undoStack.pop();
        redoStack.push(current);
        const previous = JSON.parse(undoStack[undoStack.length - 1]);
        
        isUndoRedoAction = true;
        setEditorContent(previous);
        updateCounts();
        updateUndoRedoButtons();
    }
}

// Rehacer
function redo() {
    if (redoStack.length > 0) {
        const next = redoStack.pop();
        undoStack.push(next);
        
        isUndoRedoAction = true;
        setEditorContent(JSON.parse(next));
        updateCounts();
        updateUndoRedoButtons();
    }
}

// Actualizar estado de botones undo/redo
function updateUndoRedoButtons() {
    if (undoBtn && redoBtn) {
        undoBtn.disabled = undoStack.length <= 1;
        redoBtn.disabled = redoStack.length === 0;
    }
}

// Descargar documento
function downloadDocument() {
    if (!currentDoc) return;
    
    const contentObj = getEditorContent();
    // Convertir las páginas a texto plano
    const allText = contentObj.pages.map(page => {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = page;
        return tempDiv.textContent;
    }).join('\n\n--- Página ---\n\n');
    
    const title = docTitle.value || 'documento';
    const blob = new Blob([allText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

editor.addEventListener('input', () => {
    updateCounts();
    trackChange(getEditorContent());
});

// También escuchar cambios en las páginas (desktop)
if (pagesContainer) {
    pagesContainer.addEventListener('input', () => {
        updateCounts();
        trackChange(getEditorContent());
    });
}

saveBtn.addEventListener('click', saveDocument);
if (headerSaveBtn) headerSaveBtn.addEventListener('click', saveDocument);
newDocBtn.addEventListener('click', createDocument);

// Modal de configuración
const settingsModal = document.getElementById('settingsModal');
const manualSaveOption = document.getElementById('manualSaveOption');
const autoSaveOption = document.getElementById('autoSaveOption');

function openSettingsModal() {
    settingsModal.style.display = 'flex';
    updateSettingsUI();
}

function closeSettingsModal() {
    settingsModal.style.display = 'none';
}

function updateSettingsUI() {
    if (autoSaveEnabled) {
        autoSaveOption.classList.add('active');
        manualSaveOption.classList.remove('active');
    } else {
        manualSaveOption.classList.add('active');
        autoSaveOption.classList.remove('active');
    }
}

// Configuración de guardado
if (settingsBtn) {
    settingsBtn.addEventListener('click', openSettingsModal);
}

if (manualSaveOption) {
    manualSaveOption.addEventListener('click', () => {
        if (autoSaveEnabled) {
            autoSaveEnabled = false;
            stopAutoSave();
            updateSettingsUI();
            saveSaveSettings();
        }
    });
}

if (autoSaveOption) {
    autoSaveOption.addEventListener('click', () => {
        if (!autoSaveEnabled) {
            autoSaveEnabled = true;
            startAutoSave();
            updateSettingsUI();
            saveSaveSettings();
        }
    });
}

// Cerrar modal al hacer click fuera
if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) {
            closeSettingsModal();
        }
    });
}

function startAutoSave() {
    if (autoSaveInterval) clearInterval(autoSaveInterval);
    
    autoSaveInterval = setInterval(() => {
        if (currentDoc) {
            saveDocument();
        }
    }, 5000); // 5 segundos
}

function stopAutoSave() {
    if (autoSaveInterval) {
        clearInterval(autoSaveInterval);
        autoSaveInterval = null;
    }
}

// Event listeners para herramientas
if (undoBtn) undoBtn.addEventListener('click', undo);
if (redoBtn) redoBtn.addEventListener('click', redo);
if (downloadBtn) downloadBtn.addEventListener('click', downloadDocument);

const sidebar = document.getElementById('sidebar');
const aiPanel = document.getElementById('aiPanel');
const toggleSidebarBtn = document.getElementById('toggleSidebar');
const toggleAIBtn = document.getElementById('toggleAI');
const mainContent = document.querySelector('.main-content');

toggleSidebarBtn.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    toggleSidebarBtn.classList.toggle('collapsed');
    toggleSidebarBtn.textContent = sidebar.classList.contains('collapsed') ? '>' : '<';
    
    // En móvil, ocultar el botón del otro panel cuando este está abierto
    if (window.innerWidth <= 480) {
        if (!sidebar.classList.contains('collapsed')) {
            mainContent.classList.add('sidebar-open');
        } else {
            mainContent.classList.remove('sidebar-open');
        }
    }
});

toggleAIBtn.addEventListener('click', () => {
    aiPanel.classList.toggle('collapsed');
    toggleAIBtn.classList.toggle('collapsed');
    toggleAIBtn.textContent = aiPanel.classList.contains('collapsed') ? '<' : '>';
    
    // En móvil, ocultar el botón del otro panel cuando este está abierto
    if (window.innerWidth <= 480) {
        if (!aiPanel.classList.contains('collapsed')) {
            mainContent.classList.add('ai-open');
        } else {
            mainContent.classList.remove('ai-open');
        }
    }
});

loadDocuments();
loadSaveSettings();

// Sistema de herramientas avanzadas (solo en computadora)
const moreToolsBtn = document.getElementById('moreToolsBtn');
const lessToolsBtn = document.getElementById('lessToolsBtn');
const basicTools = document.getElementById('basicTools');
const advancedTools = document.getElementById('advancedTools');
const headerLeft = document.querySelector('.header-left');

if (moreToolsBtn) {
    moreToolsBtn.addEventListener('click', () => {
        basicTools.style.display = 'none';
        advancedTools.style.display = 'flex';
        if (headerLeft) headerLeft.style.display = 'none';
    });
}

if (lessToolsBtn) {
    lessToolsBtn.addEventListener('click', () => {
        advancedTools.style.display = 'none';
        basicTools.style.display = 'flex';
        if (headerLeft) headerLeft.style.display = 'flex';
    });
}

// Sistema de selector de categorías de herramientas
const categoryButtons = document.querySelectorAll('.category-btn');
const toolCategories = document.querySelectorAll('.tools-category');

categoryButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const category = btn.getAttribute('data-category');
        
        // Remover clase active de todos los botones
        categoryButtons.forEach(b => b.classList.remove('active'));
        
        // Agregar clase active al botón clickeado
        btn.classList.add('active');
        
        // Ocultar todas las categorías
        toolCategories.forEach(cat => cat.classList.remove('active'));
        
        // Mostrar la categoría seleccionada
        const targetCategory = document.getElementById('category' + category.charAt(0).toUpperCase() + category.slice(1));
        if (targetCategory) {
            targetCategory.classList.add('active');
        }
    });
});

// Herramientas de formato de texto
const boldBtn = document.getElementById('boldBtn');
const italicBtn = document.getElementById('italicBtn');
const underlineBtn = document.getElementById('underlineBtn');
const alignLeftBtn = document.getElementById('alignLeftBtn');
const alignCenterBtn = document.getElementById('alignCenterBtn');
const alignRightBtn = document.getElementById('alignRightBtn');
const pageBreakBtn = document.getElementById('pageBreakBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');

if (boldBtn) boldBtn.addEventListener('click', () => document.execCommand('bold', false, null));
if (italicBtn) italicBtn.addEventListener('click', () => document.execCommand('italic', false, null));
if (underlineBtn) underlineBtn.addEventListener('click', () => document.execCommand('underline', false, null));
if (alignLeftBtn) alignLeftBtn.addEventListener('click', () => document.execCommand('justifyLeft', false, null));
if (alignCenterBtn) alignCenterBtn.addEventListener('click', () => document.execCommand('justifyCenter', false, null));
if (alignRightBtn) alignRightBtn.addEventListener('click', () => document.execCommand('justifyRight', false, null));

// Sistema de páginas
let currentZoom = 1;

if (pageBreakBtn) {
    pageBreakBtn.addEventListener('click', () => {
        const newPage = document.createElement('div');
        newPage.className = 'page';
        const pageNum = pagesContainer.children.length + 1;
        newPage.setAttribute('data-page', pageNum);
        
        const pageContent = document.createElement('div');
        pageContent.className = 'page-content';
        pageContent.setAttribute('contenteditable', 'true');
        pageContent.setAttribute('spellcheck', 'false');
        
        newPage.appendChild(pageContent);
        pagesContainer.appendChild(newPage);
        
        // Enfocar la nueva página
        pageContent.focus();
        
        // Actualizar contador de páginas
        updatePageCount();
    });
}

if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
        if (currentZoom < 2) {
            currentZoom += 0.1;
            pagesContainer.style.transform = `scale(${currentZoom})`;
            pagesContainer.style.transformOrigin = 'top center';
        }
    });
}

if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
        if (currentZoom > 0.5) {
            currentZoom -= 0.1;
            pagesContainer.style.transform = `scale(${currentZoom})`;
            pagesContainer.style.transformOrigin = 'top center';
        }
    });
}

// Nuevas herramientas - Sección Insertar
const insertTableBtn = document.getElementById('insertTableBtn');
const insertImageBtn = document.getElementById('insertImageBtn');
const insertLinkBtn = document.getElementById('insertLinkBtn');

if (insertTableBtn) {
    insertTableBtn.addEventListener('click', () => {
        const table = '<table border="1" style="border-collapse: collapse; width: 100%;"><tr><td>Celda 1</td><td>Celda 2</td></tr><tr><td>Celda 3</td><td>Celda 4</td></tr></table>';
        document.execCommand('insertHTML', false, table);
    });
}

if (insertImageBtn) {
    insertImageBtn.addEventListener('click', () => {
        const url = prompt('Ingresa la URL de la imagen:');
        if (url) {
            document.execCommand('insertImage', false, url);
        }
    });
}

if (insertLinkBtn) {
    insertLinkBtn.addEventListener('click', () => {
        const url = prompt('Ingresa la URL del enlace:');
        if (url) {
            document.execCommand('createLink', false, url);
        }
    });
}

// Nuevas herramientas - Sección Presentación
const fullscreenBtn = document.getElementById('fullscreenBtn');

if (fullscreenBtn) {
    fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            pagesContainer.requestFullscreen().catch(err => {
                alert('Error al entrar en pantalla completa: ' + err.message);
            });
        } else {
            document.exitFullscreen();
        }
    });
}

// Nuevas herramientas - Sección Archivo
const renameBtn = document.getElementById('renameBtn');
const printBtn = document.getElementById('printBtn');
const exportPdfBtn = document.getElementById('exportPdfBtn');

if (renameBtn) {
    renameBtn.addEventListener('click', () => {
        const newName = prompt('Ingresa el nuevo nombre del documento:', docTitle.value);
        if (newName && newName.trim()) {
            docTitle.value = newName.trim();
            mobileDocTitle.value = newName.trim();
            // Actualizar el título del documento actual
            if (currentDocId) {
                const docs = JSON.parse(localStorage.getItem('documents') || '[]');
                const doc = docs.find(d => d.id === currentDocId);
                if (doc) {
                    doc.title = newName.trim();
                    localStorage.setItem('documents', JSON.stringify(docs));
                    loadDocuments();
                }
            }
        }
    });
}

if (printBtn) {
    printBtn.addEventListener('click', () => {
        window.print();
    });
}

if (exportPdfBtn) {
    exportPdfBtn.addEventListener('click', () => {
        if (!currentDoc) return;
        
        const contentObj = getEditorContent();
        const title = docTitle.value || 'documento';
        
        // Crear HTML formateado con todas las páginas
        let htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <style>
        body {
            font-family: Georgia, serif;
            max-width: 8.5in;
            margin: 20px auto;
            padding: 20px;
            background: #f5f5f5;
        }
        .page {
            background: white;
            padding: 1in;
            margin-bottom: 20px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            min-height: 11in;
        }
        .page-content {
            font-size: 1.125rem;
            line-height: 1.8;
        }
        @media print {
            body { background: white; margin: 0; padding: 0; }
            .page { box-shadow: none; page-break-after: always; margin: 0; }
        }
    </style>
</head>
<body>
    <h1 style="text-align: center; margin-bottom: 30px;">${title}</h1>
`;
        
        // Agregar cada página
        contentObj.pages.forEach((pageContent, index) => {
            htmlContent += `
    <div class="page">
        <div class="page-content">${pageContent}</div>
    </div>`;
        });
        
        htmlContent += `
</body>
</html>`;
        
        // Descargar el archivo HTML
        const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${title}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
}

// Función para verificar si una página está llena y crear una nueva automáticamente
function checkPageOverflow(pageContent) {
    if (!pageContent) return;
    
    // Verificar si el contenido excede la altura del contenedor
    if (pageContent.scrollHeight > pageContent.clientHeight + 10) {
        const currentPage = pageContent.closest('.page');
        const pageNum = parseInt(currentPage.getAttribute('data-page'));
        
        // Verificar si ya existe una página siguiente
        let nextPage = document.querySelector(`.page[data-page="${pageNum + 1}"]`);
        
        if (!nextPage) {
            // Crear nueva página
            const newPage = document.createElement('div');
            newPage.className = 'page';
            const newPageNum = pagesContainer.children.length + 1;
            newPage.setAttribute('data-page', newPageNum);
            
            const newPageContent = document.createElement('div');
            newPageContent.className = 'page-content';
            newPageContent.setAttribute('contenteditable', 'true');
            newPageContent.setAttribute('spellcheck', 'false');
            
            newPage.appendChild(newPageContent);
            pagesContainer.appendChild(newPage);
            nextPage = newPage;
            
            // Actualizar contador
            updatePageCount();
        }
        
        // Guardar posición del cursor antes de mover contenido
        const selection = window.getSelection();
        let savedCursorPosition = 0;
        let wasAtEnd = false;
        
        if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            savedCursorPosition = range.startOffset;
            const textLength = pageContent.textContent.length;
            wasAtEnd = textLength - savedCursorPosition < 5;
        }
        
        // Mover el exceso de contenido a la siguiente página
        const nextPageContent = nextPage.querySelector('.page-content');
        if (nextPageContent && pageContent.scrollHeight > pageContent.clientHeight) {
            // Obtener el texto plano (sin HTML) para dividirlo correctamente
            const currentText = pageContent.textContent;
            const words = currentText.split(/\s+/);
            
            // Intentar mover aproximadamente el 20% del contenido al final
            const splitPoint = Math.floor(words.length * 0.8);
            const remainingWords = words.slice(0, splitPoint).join(' ');
            const overflowWords = words.slice(splitPoint).join(' ');
            
            // Actualizar contenidos usando texto plano
            pageContent.textContent = remainingWords;
            
            // Si la siguiente página está vacía, agregar el overflow
            if (!nextPageContent.textContent.trim()) {
                nextPageContent.textContent = overflowWords;
            } else {
                // Si tiene contenido, agregarlo al inicio
                nextPageContent.textContent = overflowWords + ' ' + nextPageContent.textContent;
            }
            
            // Si el usuario estaba escribiendo al final, mover el cursor a la siguiente página
            if (wasAtEnd) {
                nextPageContent.focus();
                const newRange = document.createRange();
                const sel = window.getSelection();
                newRange.selectNodeContents(nextPageContent);
                newRange.collapse(false);
                sel.removeAllRanges();
                sel.addRange(newRange);
            }
        }
    }
}

// Actualizar contador de palabras desde las páginas
function updateWordCountFromPages() {
    const allText = Array.from(document.querySelectorAll('.page-content'))
        .map(page => page.textContent)
        .join(' ');
    
    const words = allText.trim().split(/\s+/).filter(word => word.length > 0);
    const chars = allText.length;
    
    wordCount.textContent = `${words.length} palabras`;
    charCount.textContent = `${chars} caracteres`;
    updatePageCount();
}

// Escuchar cambios en el contenido de las páginas
if (pagesContainer) {
    pagesContainer.addEventListener('input', (e) => {
        updateWordCountFromPages();
        
        // Verificar si la página actual está llena
        if (e.target && e.target.classList.contains('page-content')) {
            checkPageOverflow(e.target);
        }
    });
    updateWordCountFromPages();
    
    // Actualizar contador de páginas cuando el usuario hace clic o cambia de foco en una página
    pagesContainer.addEventListener('focus', updatePageCount, true);
    pagesContainer.addEventListener('click', updatePageCount);
}
