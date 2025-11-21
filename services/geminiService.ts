import { GoogleGenAI, Type, Schema } from "@google/genai";
import { TranscriptSegment, EditMode, Language } from "../types";

// Initialize API Client
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// Helper to convert file to base64
const fileToGenerativePart = async (file: File): Promise<{ inlineData: { data: string; mimeType: string } }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = (reader.result as string).split(',')[1];
      resolve({
        inlineData: {
          data: base64String,
          mimeType: file.type,
        },
      });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

const transcriptSchema: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      speaker: { type: Type.STRING, description: "Name or label of the speaker (e.g., Speaker 1)" },
      startTime: { type: Type.STRING, description: "Start time of the segment in MM:SS format" },
      text: { type: Type.STRING, description: "The transcribed text" },
    },
    required: ["speaker", "startTime", "text"],
  },
};

export const transcribeAudio = async (file: File, language: Language): Promise<TranscriptSegment[]> => {
  try {
    const audioPart = await fileToGenerativePart(file);
    
    const model = "gemini-2.5-flash";
    
    let prompt = "";
    
    if (language === 'es') {
      prompt = "Transcripción detallada del audio en castellano. Realiza una diarización precisa identificando a los hablantes con etiquetas distintas y secuenciales como 'Speaker 1', 'Speaker 2', etc. Genera una lista JSON con el hablante, el tiempo de inicio (MM:SS) y el texto literal.";
    } else {
      prompt = "Egin audioaren transkripzio zehatza euskaraz. Identifikatu hizlariak etiketa ezberdin eta sekuentzialekin ('Speaker 1', 'Speaker 2', etab). Sortu JSON zerrenda bat hizlaria, hasiera-ordua (MM:SS) eta testu literalarekin.";
    }

    const response = await ai.models.generateContent({
      model: model,
      contents: {
        parts: [
            audioPart,
            { text: prompt }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: transcriptSchema,
        systemInstruction: language === 'es' 
          ? "Eres un transcriptor experto para periodistas. Tu objetivo es capturar el diálogo con precisión, identificando cambios de hablante."
          : "Kazetarientzako transkribatzaile aditua zara. Zure helburua elkarrizketa zehaztasunez jasotzea da, hizlari aldaketak identifikatuz."
      }
    });

    const jsonText = response.text;
    if (!jsonText) throw new Error("No response from Gemini");
    
    const data = JSON.parse(jsonText);
    
    // Add unique IDs for React rendering
    return data.map((item: any, index: number) => ({
      ...item,
      id: `seg-${index}-${Date.now()}`
    }));

  } catch (error) {
    console.error("Transcription failed", error);
    throw error;
  }
};

export const refineTranscript = async (
  segments: TranscriptSegment[], 
  mode: EditMode,
  language: Language
): Promise<TranscriptSegment[]> => {
  if (mode === EditMode.RAW) return segments;

  const model = "gemini-2.5-flash"; // Flash is fast enough for text processing
  
  let prompt = "";
  
  if (language === 'es') {
    if (mode === EditMode.CLEANED) {
      prompt = "Elimina las muletillas, repeticiones innecesarias, titubeos ('eh', 'mmm') y falsos comienzos del siguiente texto. Mantén el significado exacto y el tono, pero hazlo más legible. Devuelve el mismo formato JSON.";
    } else if (mode === EditMode.JOURNALISTIC) {
      prompt = "Reescribe el texto con un estilo periodístico formal. Corrige la gramática, mejora la fluidez y utiliza un vocabulario más preciso y profesional, manteniendo la veracidad de las declaraciones. Devuelve el mismo formato JSON.";
    }
  } else {
    // Basque prompts
    if (mode === EditMode.CLEANED) {
      prompt = "Ezabatu betegarriak, alferrikako errepikapenak eta zalantza-hotsak ('em', 'ba') hurrengo testutik. Mantendu esanahia eta tonua, baina egin irakurgarriagoa. Itzuli JSON formatu bera.";
    } else if (mode === EditMode.JOURNALISTIC) {
      prompt = "Berridatzi testua kazetaritza-estilo formalarekin. Zuzendu gramatika, hobetu jariotasuna eta erabili hiztegi zehatzagoa eta profesionalagoa, adierazpenen egiazkotasuna mantenduz. Itzuli JSON formatu bera.";
    }
  }

  // We send the JSON structure and ask for the same structure back with modified text
  const contentText = JSON.stringify(segments.map(({ id, ...rest }) => rest));

  try {
    const response = await ai.models.generateContent({
      model: model,
      contents: {
        parts: [
            { text: prompt },
            { text: contentText }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: transcriptSchema,
      }
    });

    const jsonText = response.text;
    if (!jsonText) throw new Error("No response from Gemini");

    const data = JSON.parse(jsonText);
     // Restore IDs or generate new ones. 
     // Note: We assume the array length matches. If Gemini merges segments, we regenerate IDs.
     return data.map((item: any, index: number) => ({
        ...item,
        id: segments[index]?.id || `seg-refined-${index}-${Date.now()}`
      }));

  } catch (error) {
    console.error("Refinement failed", error);
    throw error;
  }
};