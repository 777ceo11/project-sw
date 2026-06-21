import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#7a8aba",
        periwinkle: "#8ba1d4",
        chromeIndigo: "#3d4f97",
        carbon: "#21242e",
        signal: "#f68d1f",
        amber: "#ecab37",
        navGold: "#e48600",
        platinum: "#dedede",
      },
      fontFamily: {
        sans: ["Arial", "Helvetica", "sans-serif"],
      },
      borderRadius: {
        DEFAULT: "0px",
        none: "0px",
        full: "9999px",
        // Overriding other default sizes to 0px if they want border-radius to be 0 (sharp) by default,
        // and only rounded-full available.
        sm: "0px",
        md: "0px",
        lg: "0px",
        xl: "0px",
        "2xl": "0px",
        "3xl": "0px",
      },
    },
  },
  plugins: [],
};

export default config;
