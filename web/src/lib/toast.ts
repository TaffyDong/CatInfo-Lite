/** 轻量全局 toast：成功/失败浮窗提示，3 秒自动消失，再次调用替换内容并重置计时。 */
import { reactive } from 'vue';

export type ToastType = 'success' | 'error';

export interface ToastState {
  message: string;
  type: ToastType;
  visible: boolean;
}

/** 当前 toast 状态（供根组件模板绑定）。 */
export const toast = reactive<ToastState>({ message: '', type: 'success', visible: false });

let timer: ReturnType<typeof setTimeout> | null = null;

/** 显示一条 toast；默认成功类型。 */
export function showToast(message: string, type: ToastType = 'success'): void {
  toast.message = message;
  toast.type = type;
  toast.visible = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    toast.visible = false;
    timer = null;
  }, 3000);
}
