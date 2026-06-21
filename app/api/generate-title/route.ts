import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL_NAME } from "../../../lib/constants";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
});

export async function POST(request: Request) {
  try {
    const { presentationText } = await request.json();

    if (!presentationText) {
      return NextResponse.json(
        { error: "presentationText is required." },
        { status: 400 }
      );
    }

    const systemInstruction = 
      "당신은 작명 전문가입니다. 제공받은 발표 대본(스크립트) 내용을 요약하여 어울리는 핵심 제목을 딱 1개만 생성합니다. 제목의 길이는 15자 내외여야 하며, 큰따옴표나 작은따옴표, 느낌표, 마침표 같은 문장부호나 특수문자는 절대 포함하지 마십시오. 오직 제목 텍스트 그 자체만 JSON 형식으로 반환해야 합니다.";

    const prompt = `[발표 대본]\n${presentationText}\n\n위 발표 대본을 읽고 어울리는 한 줄 제목을 생성해 주세요.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING" },
          },
          required: ["title"],
        },
      },
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("No text response from Gemini API");
    }

    const data = JSON.parse(responseText);
    return NextResponse.json({ title: data.title });

  } catch (error: any) {
    console.error("Generate Title API Error:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
