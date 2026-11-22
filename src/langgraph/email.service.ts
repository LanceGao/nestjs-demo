import { Injectable, OnModuleInit } from '@nestjs/common';
import { HumanMessage } from '@langchain/core/messages';
import { StateGraph, Annotation, START, END, interrupt, MemorySaver, Command } from '@langchain/langgraph';
import { ChatOllama } from '@langchain/ollama';
import { config } from '../config.js';

const EmailState = Annotation.Root({
    emailRequest: Annotation<string>(),
    draftEmail: Annotation<{ subject: string, body: string, recipient: string }>(),
    approvalStatus: Annotation<'pending' | 'approved' | 'rejected' | 'need_modify'>(),
    modifyFeedback: Annotation<string>(),
    revisionCount: Annotation<number>({
        default: () => 0,
        reducer: (pre, cur) => pre + cur,
    }),
    finalStatus: Annotation<string>(),
})

@Injectable()
export class EmailService implements OnModuleInit {

    private graph: any
    async onModuleInit() {
        // 初始化 chat 服务
        const llm = new ChatOllama({
            model:         config.ollama.chatModel,
            baseUrl:       config.ollama.baseUrl,
            temperature:   config.ollama.temperature,
            think: false,
            numPredict: 1024
        })

        const draftNode = async (state: typeof EmailState.State) => {
            const isRevisiton = !!state.modifyFeedback
            const prompt = isRevisiton ? `请按照 修改意见 修改邮件：\n邮件要求：${state.emailRequest}\n上次版本：${state.draftEmail}\n修改意见：${state.modifyFeedback}；\n邮件输出如下json格式：{subject: '主题', body: '邮件内容', recipient: '收件人'}`
 : `请根据用户要求 ${state.emailRequest} 编写邮件， 输出如下json格式：{subject: '主题', body: '邮件内容', recipient: '收件人'}`
            console.log('draftNode', isRevisiton, prompt)
            const response = await llm.invoke([new HumanMessage(prompt)])
            console.log('draftNode-llm', response)
            // 解析 JSON 字符串
            let draft: { subject: string, body: string, recipient: string }
            try {
                const json = (response.content as string).replace(/```json\n?|\n?```/g, '').trim()
                draft = JSON.parse(json)
            } catch (error) {
                draft = { subject: '', body: '', recipient: '' }
            }
            return { draftEmail: draft, approvalStatus: 'pending' as const, revisionCount: isRevisiton ? 1 : 0 }
        }

        const waitNode = async (state: typeof EmailState.State) => {
            const decision = interrupt({
                type: 'email_review',
                message: '邮件已生成，请审批',
                draftEmail: state.draftEmail,
                options: {
                    approve: '批准，直接发送',
                    reject: '拒绝发送',
                    need_modify: '需要修改邮件',
                }
            })
            console.log('人工决定结果', decision, 'typeof', typeof decision)
            if (typeof decision === 'string') {
                return { approvalStatus: decision as 'rejected' | 'approved' }
            }
            if (typeof decision === 'object' && decision.action === 'need_modify') {
                return { approvalStatus: 'need_modify', modifyFeedback: decision.feedback }
            }
            console.log('人工决定结果===')
            return {approvalStatus: 'rejected' as const}
        }

        const routeByStatus = async (state: typeof EmailState.State) => {
            switch(state.approvalStatus) {
                case 'approved':
                    return 'sendNode'
                case 'rejected':
                    return 'cancleNode'
                default:
                    return 'draftNode'
            }
        }

        const sendNode = async (state: typeof EmailState.State) => {
            return { finalStatus: `邮件已发送! \n主题：${state.draftEmail.subject}\n收件人：${state.draftEmail.recipient}` }
        }
        
        const cancleNode = async (state: typeof EmailState.State) => {
            return { finalStatus: `邮件已取消发送! \n主题：${state.draftEmail.subject}\n收件人：${state.draftEmail.recipient}` }
        }

        this.graph = new StateGraph(EmailState)
            .addNode('draftNode', draftNode)
            .addNode('waitNode', waitNode)
            .addNode('sendNode', sendNode)
            .addNode('cancleNode', cancleNode)
            .addEdge(START, 'draftNode')
            .addEdge('draftNode', 'waitNode')
            .addConditionalEdges('waitNode', routeByStatus, {
                sendNode: 'sendNode',
                cancleNode: 'cancleNode',
                draftNode: 'draftNode',
            })
            .addEdge('sendNode', END)
            .addEdge('cancleNode', END)
            .compile({checkpointer: new MemorySaver()})
    }
    
    async sendEmail(emailRequest: string, threadId: string) {
        const response = await this.graph.invoke({ emailRequest }, {configurable: { thread_id: threadId}})
        // 处理中断情况
        if (response.__interrupt__) {
            // 中断，返回审批信息
            return {
                message: '邮件已生成，请审批',
                status: 'waiting for approval',
                threadId,
                reviewData: response.__interrupt__[0].value
            }
        }
        return {status: 'success', result: response}
    }

    async approveEmail(threadId: string) {
        // Command 用于重新触发工作流
        const response =  await this.graph.invoke(new Command({resume: 'approved'}), {configurable: { thread_id: threadId}})
        console.log('approveEmail', response)
        return {
            status: 'email sended',
            finalStatus: response.finalStatus,
        }
    }
    async rejectEmail(threadId: string) {
        // Command 用于重新触发工作流
        const response =  await this.graph.invoke(new Command({resume: 'rejected'}), {configurable: { thread_id: threadId}})
        console.log('rejectEmail', response)
        return {
            status: 'email canceled',
            finalStatus: response.finalStatus,
        }
    }
    async modifyEmail(threadId: string, feedback: string) {
        // Command 用于重新触发工作流
        const response =  await this.graph.invoke(new Command({resume: {action: 'need_modify', feedback}}), {configurable: { thread_id: threadId}})
        console.log('modifyEmail', response)
        if (response.__interrupt__) {
            return {
                status: 'waitting for approval',
                threadId,
                reviewData: response.__interrupt__[0].value,
                message: '邮件已修改，请审批',
            }
        }
        return {status: 'success', result: response}
    }
    async getEmailStatus(threadId: string) {
        const state = await this.graph.getState({configurable: { thread_id: threadId}})
        console.log('getEmailStatus', state)
        if (!state.values || Object.keys(state.values).length === 0)
        return {message: "邮件状态不存在"}
        return state.values
    }
}
