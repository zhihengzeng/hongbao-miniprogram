// index.js
const questionsConfig = require('../config/questions.js');
const redPacketsConfig = require('../config/redPackets.js');

Page({
  data: {
    packets: Array(9).fill({ status: 'normal' }),
    remainingDraws: 0,
    isDrawing: false,
    userInfo: null,
    questionsConfig: questionsConfig.questions,
    redPacketsConfig: redPacketsConfig.packets,  // 确保正确引入配置
    openedIndexes: [],
    isLoading: true,
    showQuestionDialog: false,
    showSuccessToast: false,  // 添加成功提示状态
    currentQuestion: '',
    currentHint: '',
    currentAnswer: '',
    currentQuestionIndex: null,
    showPacketDialog: false,
    currentAmount: '',
    currentCode: '',
    answeredQuestions: [],
    userInput: '',
    canGetMoreDraws: true,
    isSubmitting: false,  // 添加提交状态标记
    remainingBigPackets: 0,
    currentHighlight: -1, // 当前高亮的红包索引
    drawInterval: null,   // 轮询定时器
  },

  onLoad: async function() {
    // 验证红包配置是否正确
    console.log('完整的红包配置：', redPacketsConfig.packets);
    console.log('大红包总数：', redPacketsConfig.packets.filter(p => p.isBigPacket).length);

    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }
    wx.cloud.init({
      env: 'hongbao-2gaz2wyiefd6900e',
      traceUser: true
    });

    // 显示加载中
    wx.showLoading({
      title: '加载中...',
      mask: true
    });

    await this.initUserData();

    // 隐藏加载中
    wx.hideLoading();
    this.setData({ isLoading: false });
  },

  async initUserData() {
    try {
      const db = wx.cloud.database();
      const userRes = await db.collection('users').get();
      
      // 直接使用 redPacketsConfig.packets
      const allPackets = redPacketsConfig.packets;
      console.log('所有红包配置：', allPackets);
      
      if (userRes.data.length === 0) {
        const newUser = {
          drawCount: 3,
          redPackets: [],
          totalAmount: 0,
          openedIndexes: [],
          answeredQuestions: [],
          createTime: db.serverDate()
        };
        
        const addRes = await db.collection('users').add({
          data: newUser
        });

        // 计算初始大红包数量
        const totalBigPackets = allPackets.filter(p => p.isBigPacket).length;
        console.log('初始大红包总数：', totalBigPackets);
        
        this.setData({ 
          remainingDraws: 3,
          openedIndexes: [],
          answeredQuestions: [],
          userInfo: { ...newUser, _id: addRes._id },
          canGetMoreDraws: true,
          remainingBigPackets: totalBigPackets
        });
      } else {
        const userInfo = userRes.data[0];
        console.log('已开启的红包索引：', userInfo.openedIndexes);
        
        const packets = Array(9).fill({ status: 'normal' }).map((packet, index) => ({
          status: userInfo.openedIndexes.includes(index) ? 'opened' : 'normal'
        }));

        // 计算未开启的红包中的大红包数量
        const remainingBigPackets = allPackets
          .filter((packet, index) => !userInfo.openedIndexes.includes(index) && packet.isBigPacket)
          .length;

        console.log('未开启的大红包数量：', remainingBigPackets);

        this.setData({
          remainingDraws: userInfo.drawCount,
          userInfo: userInfo,
          openedIndexes: userInfo.openedIndexes || [],
          answeredQuestions: userInfo.answeredQuestions || [],
          canGetMoreDraws: userInfo.answeredQuestions.length < this.data.questionsConfig.length,
          packets: packets,
          remainingBigPackets: remainingBigPackets
        });
      }
    } catch (error) {
      console.error('初始化用户数据失败：', error);
      wx.showToast({
        title: '获取用户信息失败',
        icon: 'none'
      });
    }
  },

  // 显示获取次数对话框
  showGetDrawsDialog() {
    // 先检查是否还有可用问题
    const availableQuestions = Array.from(
      { length: this.data.questionsConfig.length }, 
      (_, i) => i
    ).filter(i => !this.data.answeredQuestions.includes(i));

    if (availableQuestions.length === 0) {
      wx.showToast({
        title: '所有问题已回答完',
        icon: 'none',
        duration: 2000
      });
      // 禁用获取次数按钮
      this.setData({
        canGetMoreDraws: false
      });
      return;
    }

    wx.showModal({
      title: '获取抽奖次数',
      content: '回答问题即可获得抽奖次数，是否继续？',
      success: (res) => {
        if (res.confirm) {
          this.askQuestion();
        }
      }
    });
  },

  // 显示问题对话框
  askQuestion() {
    console.log('当前已回答的问题：', this.data.answeredQuestions);
    console.log('问题总数：', this.data.questionsConfig.length);
    
    // 获取未回答的问题索引
    const availableQuestions = this.data.questionsConfig
      .map((_, index) => index)
      .filter(index => !this.data.answeredQuestions.includes(index));

    console.log('可用问题索引：', availableQuestions);

    if (availableQuestions.length === 0) {
      wx.showToast({
        title: '所有问题已回答完',
        icon: 'none',
        duration: 2000
      });
      // 禁用获取次数按钮
      this.setData({
        canGetMoreDraws: false
      });
      return;
    }

    // 随机选择一个未回答的问题
    const randomIndex = Math.floor(Math.random() * availableQuestions.length);
    const questionIndex = availableQuestions[randomIndex];
    const questionInfo = this.data.questionsConfig[questionIndex];
    
    console.log('选中的问题索引：', questionIndex);
    console.log('选中的问题：', questionInfo);

    this.setData({
      showQuestionDialog: true,
      currentQuestion: questionInfo.question,
      currentHint: questionInfo.hint,
      currentAnswer: questionInfo.hint,
      currentQuestionIndex: questionIndex,
      userInput: ''
    });
  },

  // 处理输入
  handleInput(e) {
    this.setData({
      userInput: e.detail.value
    });
  },

  // 处理确认按钮
  handleConfirm() {
    // 如果正在提交中，直接返回
    if (this.data.isSubmitting) {
      return;
    }

    const userAnswer = this.data.userInput;
    if (userAnswer === this.data.currentAnswer) {
      // 设置提交状态为true
      this.setData({ isSubmitting: true });
      
      const db = wx.cloud.database();
      
      db.collection('users').doc(this.data.userInfo._id).update({
        data: {
          drawCount: db.command.inc(1),
          answeredQuestions: db.command.push(this.data.currentQuestionIndex)
        }
      }).then(() => {
        const newAnsweredQuestions = [...this.data.answeredQuestions, this.data.currentQuestionIndex];
        
        this.setData({
          remainingDraws: this.data.remainingDraws + 1,
          showQuestionDialog: false,
          userInput: '',
          answeredQuestions: newAnsweredQuestions,
          canGetMoreDraws: newAnsweredQuestions.length < this.data.questionsConfig.length,
          isSubmitting: false  // 重置提交状态
        });

        wx.showToast({
          title: '获得1次抽奖机会',
          icon: 'none',
          duration: 2000,
          mask: true
        });
      }).catch(error => {
        console.error('提交答案失败：', error);
        // 发生错误时也要重置提交状态
        this.setData({ isSubmitting: false });
      });
    } else {
      wx.showToast({
        title: '回答错误',
        icon: 'error'
      });
    }
  },

  // 关闭问题对话框
  closeQuestionDialog() {
    this.setData({
      showQuestionDialog: false,
      userInput: ''  // 清空输入
    });
  },

  startDraw() {
    if (this.data.isDrawing) return;

    this.setData({ isDrawing: true });

    let count = 0;
    const timer = setInterval(() => {
      const availableIndexes = Array.from({ length: 9 }, (_, i) => i)
        .filter(i => !this.data.openedIndexes.includes(i));

      if (availableIndexes.length === 0) {
        clearInterval(timer);
        wx.showToast({
          title: '所有红包已被抽完',
          icon: 'none'
        });
        this.setData({ isDrawing: false });
        return;
      }

      const randomIndex = availableIndexes[Math.floor(Math.random() * availableIndexes.length)];
      const packets = this.data.packets.map((p, idx) => ({
        ...p,
        status: idx === randomIndex ? 'highlight' : (this.data.openedIndexes.includes(idx) ? 'opened' : 'normal')
      }));

      this.setData({ packets });
      count++;

      if (count > 20) {
        clearInterval(timer);
        this.revealPacket(randomIndex);
      }
    }, 100);
  },

  async revealPacket(index) {
    // 停止动画
    this.setData({ isDrawing: false });

    // 这里是你现有的逻辑
    try {
      const packetInfo = this.data.redPacketsConfig[index];
      const packets = this.data.packets;
      packets[index].status = 'opened';
      
      const db = wx.cloud.database();
      
      await db.collection('users').doc(this.data.userInfo._id).update({
        data: {
          drawCount: db.command.inc(-1),
          totalAmount: db.command.inc(Number(packetInfo.amount)),
          openedIndexes: db.command.push([index]),
          redPackets: db.command.push({
            amount: Number(packetInfo.amount),
            code: packetInfo.code,
            isBigPacket: packetInfo.isBigPacket,
            createTime: db.serverDate()
          })
        }
      });

      this.setData({
        packets,
        remainingDraws: this.data.remainingDraws - 1,
        openedIndexes: [...this.data.openedIndexes, index],
        showPacketDialog: true,
        currentAmount: packetInfo.amount,
        currentCode: packetInfo.code,
        remainingBigPackets: packetInfo.isBigPacket 
          ? this.data.remainingBigPackets - 1 
          : this.data.remainingBigPackets
      });
    } catch (error) {
      console.error('抽奖失败：', error);
      wx.showToast({
        title: '抽奖失败，请重试',
        icon: 'none'
      });
      this.setData({ isDrawing: false });
    }
  },

  // 新增方法：复制口令
  copyCode() {
    wx.setClipboardData({
      data: this.data.currentCode,
      success: () => {
        wx.showToast({
          title: '口令已复制',
          icon: 'success',
          duration: 1500
        });
      }
    });
  },

  // 新增方法：关闭红包弹窗
  closePacketDialog() {
    this.setData({
      showPacketDialog: false
    });
  },

  // 添加图片加载错误处理
  imageError(e) {
    console.error('图片加载失败:', e);
  },

  imageLoad(e) {
    console.log('图片加载成功:', e);
  }
});
