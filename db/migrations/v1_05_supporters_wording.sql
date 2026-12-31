-- v1.3：赞赏统一改称「打赏」，同步存量赞赏墙默认徽章文案
UPDATE supporters SET badge = '打赏牌友' WHERE badge = '赞赏牌友';
