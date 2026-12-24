import { Alert, Linking, Platform } from "react-native";
import { PRIVACY_URL } from "./config";
import { kvGet, kvSet } from "./db";

/** 不放进备份：换设备或恢复数据后要重新征得同意 */
const CONSENT_KEY = "ai_consent";

const TITLE = "使用 AI 功能前请确认";
const MESSAGE =
  "生成计划、督促语和复盘时，你的目标、任务、完成情况和填写的卡点，会经我们的服务器发送给第三方 AI 服务商 DeepSeek 处理。\n\n不同意也能使用，计划改在手机上生成。之后可在「设置」里更改。";

export type ConsentResult = "granted" | "declined" | "cancelled";

export function hasAIConsent(): boolean {
  return kvGet(CONSENT_KEY) === "granted";
}

export function hasDeclinedAI(): boolean {
  return kvGet(CONSENT_KEY) === "declined";
}

export function setAIConsent(granted: boolean): void {
  kvSet(CONSENT_KEY, granted ? "granted" : "declined");
}

export function requestAIConsent(): Promise<ConsentResult> {
  if (hasAIConsent()) return Promise.resolve("granted");

  return new Promise((resolve) => {
    const answer = (granted: boolean) => {
      setAIConsent(granted);
      resolve(granted ? "granted" : "declined");
    };

    // react-native-web 的 Alert 是空实现，不单独处理的话 Promise 永远不返回
    if (Platform.OS === "web") {
      answer(window.confirm(`${TITLE}\n\n${MESSAGE}`));
      return;
    }

    Alert.alert(TITLE, MESSAGE, [
      {
        text: "查看隐私政策",
        onPress: () => {
          Linking.openURL(PRIVACY_URL);
          resolve("cancelled");
        },
      },
      { text: "不同意", onPress: () => answer(false) },
      { text: "同意", isPreferred: true, onPress: () => answer(true) },
    ]);
  });
}
