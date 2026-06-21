import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL_NAME } from "../../../lib/constants";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
});

export async function POST(request: Request) {
  try {
    const { presentationText, persona, question } = await request.json();

    if (!presentationText || !persona || !question) {
      return NextResponse.json(
        { error: "presentationText, persona, and question are required." },
        { status: 400 }
      );
    }

    let personaContext = "";
    switch (persona) {
      case "professor":
        personaContext = "학술적으로 엄밀한 교수";
        break;
      case "investor":
        personaContext = "비즈니스 관점의 까다로운 투자자";
        break;
      case "student":
        personaContext = "비판적인 대학원 동료";
        break;
    }

    const systemInstruction =
      "당신은 발표 코칭 전문가입니다. 발표자가 특정 질문에 어떻게 답하면 좋을지 모범답안을 제시하는 역할입니다. 답변은 2~4문장으로 간결하고 명확하게, 실제 발표자가 말할 수 있는 자연스러운 구어체로 작성해야 합니다. 반드시 한국어로만 작성하세요.";

    const prompt = `[발표 대본]\n${presentationText}\n\n[질문한 페르소나 유형]\n${personaContext}\n\n[질문]\n${question}\n\n위 발표 대본의 내용을 바탕으로, 발표자가 이 질문에 답변할 때 참고할 수 있는 모범답안을 2~4문장으로 작성해주세요. 실제 발표자가 직접 말하는 것처럼 1인칭 구어체로 작성해주세요.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            sampleAnswer: { type: "STRING" },
          },
          required: ["sampleAnswer"],
        },
      },
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("No text response from Gemini API");
    }

    const data = JSON.parse(responseText);
    return NextResponse.json({ sampleAnswer: data.sampleAnswer });

  } catch (error: any) {
    console.error("Sample Answer API Error:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
