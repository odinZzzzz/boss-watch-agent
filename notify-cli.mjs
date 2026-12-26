import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { json } from './store.mjs';
import { configure, disable, deliver, hermesClient } from './notify.mjs';

const dir = fileURLToPath(new URL('./local/', import.meta.url));
const [action, exe] = process.argv.slice(2);
const client = () => hermesClient(exe);
const notices = {
  accepted: 'Hermes 微信私聊：发送接口已确认成功。',
  rate_limited: 'Hermes 微信私聊：通道限流，未取得成功回执。已停止发送，请稍后核对微信。',
  cooldown: '微信发送冷却中，本次未提交。至少等 5 分钟再手动处理。',
  retry_blocked: '未补发。仅支持对本版本确认限流或会话失效且仍有效的提醒手动补发一次。',
  rejected: 'Hermes 微信私聊：旧版未分类回执，未确认送达，不补发。',
  fresh_chat_needed: 'Hermes 微信私聊：请在微信向 Hermes 发一条消息，刷新可用会话。',
  unknown: 'Hermes 微信私聊：发送回执不确定，未重复发送。',
  blocked: 'Hermes 微信私聊：收件人、配置或巡检结果校验未通过，已停止发送。',
  skipped: 'Hermes 跳过了发送，不视为送达。',
  uncertain: '同一提醒上次未确认送达，未重复发送。',
};
try {
  if (action === 'enable') {
    const binding = await json(join(dir, 'binding.json'));
    await configure(dir, client(), binding.account);
    console.log('已绑定 Hermes 唯一微信私聊；启用操作自身不发送消息。');
  } else if (action === 'disable') {
    await disable(dir);
    console.log('Hermes 私聊提醒已停用。');
  } else if (action === 'status') {
    const cfg = await json(join(dir, 'hermes.local.json'), true),
      last = await json(join(dir, 'delivery.local.json'), true);
    const states = {
      accepted: '发送接口确认成功',
      skipped: '通道跳过',
      unknown: '回执未知',
      rate_limited: '微信限流',
      rejected: '旧版未分类回执，未确认送达',
      fresh_chat_needed: '需要更新微信会话',
      sending: '未取得最终回执',
      silent: '无变化',
      blocked: '未发送',
    };
    console.log(
      `Hermes 微信私聊：${cfg?.enabled ? '已启用' : '未启用'}；最近状态：${states[last?.result] || '未发送'}。`,
    );
  } else if (['send', 'preview', 'now', 'retry'].includes(action)) {
    const result = await deliver(dir, client, {
      preview: action === 'preview',
      retry: action === 'retry',
    });
    if (action === 'preview') {
      console.log('只预览：' + result);
    } else if (notices[result]) {
      console.log(notices[result]);
      if (result !== 'accepted') process.exitCode = 4;
    } else if (action === 'now' || action === 'retry')
      console.log(
        {
          silent: '本次没有需发送的变化。',
          duplicate: '该提醒已提交，未重复发送。',
          disabled: '未启用微信私聊提醒。',
        }[result],
      );
    else if (!['silent', 'duplicate', 'disabled'].includes(result)) process.exitCode = 4;
  } else throw Error('Unexpected mode');
} catch {
  console.error('Hermes 通知配置或本机命令异常，已停止，未切换收件人。');
  process.exitCode = 4;
}
