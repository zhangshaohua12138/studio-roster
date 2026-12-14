/* 值班排班的数据层：window.RosterStore
 * 业务代码只通过它读写，不直接使用 localStorage。
 * 存储内容：
 *   state:'state'     —— 周期设置、人员池、节假日
 *   state:'schedule'  —— 当前排班结果（含生成时间与手动调整标记）
 *   items:history     —— 每次生成的留档（供以后追溯）
 */
(function () {
  'use strict';
  if (!window.StudioStore) {
    if (window.console && console.warn) console.warn('store-base.js 未加载，RosterStore 不可用');
    return;
  }
  window.RosterStore = window.StudioStore.create('roster', {
    defaults: { state: null, schedule: null }
  });
})();
