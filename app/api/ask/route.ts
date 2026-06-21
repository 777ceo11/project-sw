import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL_NAME } from "../../../lib/constants";

// Initialize the GoogleGenAI client using the API key
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
});

export async function POST(request: Request) {
  try {
    const { presentationText, persona, conversationHistory } = await request.json();

    if (!presentationText || !persona) {
      return NextResponse.json(
        { error: "presentationText and persona are required." },
        { status: 400 }
      );
    }

    // Define persona-specific system instructions
    let systemInstruction = "";
    switch (persona) {
      case "professor":
        systemInstruction =
          "당신은 발표를 듣고 있는 대학 교수입니다. 발표 대본을 학술적 엄밀성, 연구 방법론, 논리적 허점의 관점에서 철저하게 평가하고 질문합니다. 지적이고 권위 있으며, 다소 까다롭게 질문을 던지는 어조를 유지하세요. 오직 한국어로만 질문하세요.";
        break;
      case "investor":
        systemInstruction =
          "당신은 벤처캐피탈(VC)의 까다로운 투자자입니다. 발표 내용을 비즈니스적 관점에서 평가하여 시장성, 수익 모델, 확장 가능성, 경쟁사 대비 차별성을 파고듭니다. 현실적이고 날카로우며, 사업적 핵심을 짚는 어조를 유지하세요. 오직 한국어로만 질문하세요.";
        break;
      case "student":
        systemInstruction =
          "당신은 발표를 듣고 있는 까다롭고 비판적인 동료 대학생입니다. 발표 내용의 실제 유용성, 사용 경험(UX), 세부 구현 디테일 및 직관적인 한계점들을 거침없이 지적합니다. 다소 깐깐하면서도 날카롭고 직설적으로 파고드는 캐주얼한 어조를 유지하세요. 오직 한국어로만 질문하세요.";
        break;
      default:
        return NextResponse.json(
          { error: "Invalid persona specified." },
          { status: 400 }
        );
    }

    // Build the user prompt based on whether history exists
    let prompt = "";
    if (!conversationHistory || conversationHistory.length === 0) {
      prompt = `[발표 대본]\n${presentationText}\n\n위 발표 대본을 읽고, 당신의 페르소나에 맞춰 발표자가 답변하기 까다롭고 날카로운 '첫 번째 질문'을 1개 생성해 주세요. 반드시 2~3문장 이내로 명확하게 질문해 주세요.`;
    } else {
      const historyStr = conversationHistory
        .map((item: any) => `${item.role === "persona" ? "질문자" : "발표자"}: ${item.text}`)
        .join("\n");

      prompt = `[발표 대본]\n${presentationText}\n\n[이전 대화 기록]\n${historyStr}\n\n위의 발표 대본과 이전 대화 기록을 면밀히 검토하고, 발표자가 마지막으로 한 답변에 들어있는 취약점, 모호한 부분, 혹은 생략된 디테일을 예리하게 지고 들어가거나 반박하는 '꼬리 질문'을 1개 생성해 주세요. 반드시 2~3문장 이내로 명확하게 질문해 주세요.`;
    }

    // Call the Gemini API with structured JSON output schema
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            question: { type: "STRING" },
          },
          required: ["question"],
        },
      },
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("No text response from Gemini API");
    }

    const data = JSON.parse(responseText);
    return NextResponse.json({ question: data.question });

  } catch (error: any) {
    console.error("Gemini API Error:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
