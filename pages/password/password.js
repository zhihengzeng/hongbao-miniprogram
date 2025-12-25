const passwordConfig = require('../config/password.js');

Page({
  data: {
    password: ''
  },

  onPasswordInput(e) {
    this.setData({
      password: e.detail.value
    });
  },

  verifyPassword() {
    const inputPassword = this.data.password;
    if (inputPassword === passwordConfig.password) {
      // 密码正确，跳转到抽奖页面
      wx.redirectTo({
        url: '/pages/index/index'
      });
    } else {
      // 密码错误，显示提示
      wx.showToast({
        title: '密码错误',
        icon: 'error',
        duration: 2000
      });
    }
  }
}); 