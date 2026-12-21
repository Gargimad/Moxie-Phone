import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CircleHelp, MessageCircle, Send } from 'lucide-react';
import { Permission, Role } from 'appwrite';
import { account, databaseId, ID, listRows, tables, TABLE, type MoxieUser, type Row } from '../lib/appwrite';
import './community-help.css';

const QUESTION_TABLE = TABLE.communityQuestions;
const ANSWER_TABLE = TABLE.communityAnswers;

function createdLabel(value: unknown) {
  if (typeof value !== 'string' || !value) return 'Recently';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : date.toLocaleString();
}

export default function CommunityHelp({ user }: { user: MoxieUser }) {
  const [questions, setQuestions] = useState<Row[]>([]);
  const [answers, setAnswers] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [questionTitle, setQuestionTitle] = useState('');
  const [questionBody, setQuestionBody] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);

  const loadCommunity = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [nextQuestions, nextAnswers] = await Promise.all([
        listRows(QUESTION_TABLE, [], 100),
        listRows(ANSWER_TABLE, [], 500)
      ]);
      nextQuestions.sort((a, b) => String(b.$createdAt || '').localeCompare(String(a.$createdAt || '')));
      nextAnswers.sort((a, b) => String(a.$createdAt || '').localeCompare(String(b.$createdAt || '')));
      setQuestions(nextQuestions);
      setAnswers(nextAnswers);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load community questions. Check the Appwrite tables and permissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadCommunity(); }, [loadCommunity]);

  const answersByQuestion = useMemo(() => {
    const grouped = new Map<string, Row[]>();
    for (const answer of answers) {
      const questionId = String(answer.questionID || '');
      const groupedAnswers = grouped.get(questionId) || [];
      groupedAnswers.push(answer);
      grouped.set(questionId, groupedAnswers);
    }
    return grouped;
  }, [answers]);

  async function rowPermissions() {
    const authUser = await account.get();
    return [
      Permission.read(Role.users()),
      Permission.update(Role.user(authUser.$id)),
      Permission.delete(Role.user(authUser.$id))
    ];
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      const row = await tables.createRow({
        databaseId,
        tableId: QUESTION_TABLE,
        rowId: ID.unique(),
        data: { title: questionTitle.trim(), body: questionBody.trim(), userID: user.userID, role: user.role },
        permissions: await rowPermissions()
      });
      setQuestions(current => [row as Row, ...current]);
      setQuestionTitle('');
      setQuestionBody('');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not post your question. Check the Appwrite table permissions.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>, questionId: string) {
    event.preventDefault();
    const body = (answerDrafts[questionId] || '').trim();
    if (!body) return;
    setSubmitError('');
    setAnswering(questionId);
    try {
      const row = await tables.createRow({
        databaseId,
        tableId: ANSWER_TABLE,
        rowId: ID.unique(),
        data: { questionID: questionId, body, userID: user.userID, role: user.role },
        permissions: await rowPermissions()
      });
      setAnswers(current => [...current, row as Row].sort((a, b) => String(a.$createdAt || '').localeCompare(String(b.$createdAt || ''))));
      setAnswerDrafts(current => ({ ...current, [questionId]: '' }));
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not post your reply. Check the Appwrite table permissions.');
    } finally {
      setAnswering(null);
    }
  }

  return <div className="community-help">
    <header className="page-heading">
      <div>
        <div className="eyebrow">SUPPORT EACH OTHER</div>
        <h1>Community Help</h1>
        <p>Find quick guidance or ask the Moxie community.</p>
      </div>
    </header>

    <div className="community-help-resources">
      <a className="community-help-resource" href="#community-guides">
        <span className="notification-icon"><BookOpen size={18}/></span>
        <span><b>Quick guides</b><small>Answers to common Moxie questions</small></span>
        <ArrowRight size={16}/>
      </a>
      <a className="community-help-resource" href="#community-questions">
        <span className="notification-icon"><MessageCircle size={18}/></span>
        <span><b>Ask the community</b><small>Get tips from other members</small></span>
        <ArrowRight size={16}/>
      </a>
    </div>

    <section className="community-help-section" id="community-guides">
      <div className="section-heading">
        <div><div className="eyebrow">GETTING STARTED</div><h2>Quick guides</h2></div>
      </div>
      <div className="faq-list">
        <details><summary>How do I find and sign up for an opportunity?</summary><p>Open Browse Events to search by category, date, location, or attendance type. Open an opportunity for details, then choose Sign up.</p></details>
        <details><summary>Where can I see my signups?</summary><p>Open My Events to see the opportunities you have joined. Your calendar also shows dated signups.</p></details>
        <details><summary>How do I contact an organization?</summary><p>Open the Organizations directory and view an organization’s details. Use contact information only when it is listed there.</p></details>
        <details><summary>Where do notifications appear?</summary><p>Open Notifications to see updates. They refresh while Moxie is open; phone push notifications need additional setup.</p></details>
      </div>
    </section>

    <section className="community-help-section" id="community-questions">
      <div className="section-heading">
        <div><div className="eyebrow">PEER SUPPORT</div><h2>Community questions</h2></div>
        <button type="button" className="outline-btn" onClick={() => void loadCommunity()}><CircleHelp size={15}/> Refresh</button>
      </div>
      <div className="community-safety-note" role="note">Keep it kind and helpful. Don’t include passwords, private contact details, or other sensitive information in posts.</div>
      <form className="community-question-form" onSubmit={submitQuestion}>
        <label>Question title<input value={questionTitle} onChange={event => setQuestionTitle(event.target.value)} maxLength={120} required placeholder="What would you like help with?"/></label>
        <label>Details<textarea value={questionBody} onChange={event => setQuestionBody(event.target.value)} maxLength={2000} required rows={4} placeholder="Share enough context for the community to help."/></label>
        {submitError && <div className="error-box" role="alert">{submitError}</div>}
        <button className="primary-btn" disabled={submitting}>{submitting ? 'Posting…' : 'Post question'} <Send size={15}/></button>
      </form>

      {loadError && <div className="error-box community-help-error" role="alert">{loadError}</div>}
      {loading ? <div className="page-loading"><span className="spinner"/>Loading community questions…</div> :
        questions.length ? <div className="community-question-list">{questions.map(question => {
          const questionAnswers = answersByQuestion.get(question.$id) || [];
          return <article className="community-question" key={question.$id}>
            <div className="community-question-meta"><span>{question.role === 'org' ? 'Organization member' : 'Volunteer'}</span><span>{createdLabel(question.$createdAt)}</span></div>
            <h3>{String(question.title || 'Community question')}</h3>
            <p className="community-question-body">{String(question.body || '')}</p>
            <div className="community-replies">
              <h4>{questionAnswers.length} {questionAnswers.length === 1 ? 'reply' : 'replies'}</h4>
              {questionAnswers.map(answer => <div className="community-reply" key={answer.$id}>
                <div className="community-question-meta"><span>{answer.role === 'org' ? 'Organization member' : 'Volunteer'}</span><span>{createdLabel(answer.$createdAt)}</span></div>
                <p>{String(answer.body || '')}</p>
              </div>)}
              <form className="community-reply-form" onSubmit={event => void submitAnswer(event, question.$id)}>
                <label className="sr-only" htmlFor={`reply-${question.$id}`}>Write a reply</label>
                <textarea id={`reply-${question.$id}`} value={answerDrafts[question.$id] || ''} onChange={event => setAnswerDrafts(current => ({ ...current, [question.$id]: event.target.value }))} maxLength={1500} rows={2} placeholder="Share a helpful reply…"/>
                <button type="submit" className="outline-btn" disabled={answering === question.$id || !(answerDrafts[question.$id] || '').trim()}>{answering === question.$id ? 'Sending…' : 'Reply'} <Send size={14}/></button>
              </form>
            </div>
          </article>;
        })}</div> : !loadError && <div className="feature-panel community-empty"><MessageCircle size={30}/><h2>Start the conversation</h2><p>No questions yet. Ask the first question and help make this a welcoming place for Moxie members.</p></div>}
    </section>
  </div>;
}
