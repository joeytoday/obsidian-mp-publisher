import { App, MarkdownView, Modal, Notice, Setting } from 'obsidian';
import MPPlugin from '../main';
import { markdownToHtml } from '../converter';
import { getDigestError, WECHAT_DIGEST_LIMIT } from '../publisher/digest';
import { getProgressIndicator } from './ProgressIndicator';

interface SelectedMaterial {
	media_id: string;
	url?: string;
	name?: string;
	isLocal?: boolean;
}

interface SelectedFileInfo {
	name: string;
	[path: string]: unknown;
}

// 封面图选择模态框
export class CoverImageModal extends Modal {
	plugin: MPPlugin;
	selectedMediaId: string = '';
	onImageSelected: (mediaId: string) => void;
	accountId?: string;

	constructor(app: App, plugin: MPPlugin, onImageSelected: (mediaId: string) => void, accountId?: string) {
		super(app);
		this.plugin = plugin;
		this.onImageSelected = onImageSelected;
		this.accountId = accountId;
	}

	async onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('wechat-cover-image-modal');

		const modalEl = (this.containerEl.querySelector('.modal') as HTMLElement);
		if (modalEl) {
			modalEl.classList.add('mod-wechat-cover');
		}

		contentEl.createEl('h2', { text: '选择封面图' });

		// 创建标签页切换
		const tabsContainer = contentEl.createDiv({ cls: 'wechat-cover-tabs' });

		// 素材库标签
		const materialTab = tabsContainer.createDiv({ cls: 'wechat-cover-tab active' });
		materialTab.textContent = '素材库';

		// 本地图片标签
		const localTab = tabsContainer.createDiv({ cls: 'wechat-cover-tab' });
		localTab.textContent = '本地图片';

		// 内容容器
		const contentContainer = contentEl.createDiv({ cls: 'wechat-cover-content' });

		// 素材库内容
		const materialContent = contentContainer.createDiv({ cls: 'wechat-material-content' });

		// 加载中提示
		const loadingEl = materialContent.createEl('div', {
			text: '正在加载素材...',
			cls: 'wechat-material-loading'
		});

		// 创建素材网格容器
		const materialGrid = materialContent.createDiv({ cls: 'material-grid' });

		// 创建分页控制器
		const paginationContainer = materialContent.createDiv({ cls: 'pagination-container' });

		const prevButton = paginationContainer.createEl('button', { text: '上一页' });
		prevButton.disabled = true;

		const pageInfo = paginationContainer.createEl('span');
		pageInfo.textContent = '第1页';

		const nextButton = paginationContainer.createEl('button', { text: '下一页' });
		nextButton.disabled = true;

		// 本地上传内容
		const localContent = contentContainer.createDiv({ cls: 'wechat-local-content content-hidden' });

		// 创建文件选择按钮容器
		const fileInputContainer = localContent.createDiv({ cls: 'file-input-container' });
		const fileInput = fileInputContainer.createEl('input');
		fileInput.type = 'file';
		fileInput.accept = 'image/*';

		// 创建预览区域容器
		const imagePreviewContainer = localContent.createDiv({ cls: 'image-preview-container' });
		const imagePreview = imagePreviewContainer.createEl('div', { cls: 'image-preview' });
		imagePreview.textContent = '预览区域';

		// 底部按钮
		const buttonContainer = contentEl.createDiv({ cls: 'wechat-cover-buttons' });

		// 取消按钮
		const cancelButton = buttonContainer.createEl('button', { text: '取消' });

		// 素材库确认按钮
		const materialConfirmButton = buttonContainer.createEl('button', {
			text: '确认',
			cls: 'wechat-confirm-button'
		});
		materialConfirmButton.disabled = true;

		// 本地图片确认按钮
		const localConfirmButton = buttonContainer.createEl('button', {
			text: '确认',
			cls: 'wechat-confirm-button content-hidden'
		});
		localConfirmButton.disabled = true;

		cancelButton.addEventListener('click', () => this.close());

		// 添加分页相关变量
		let currentPage = 0;
		const pageSize = 20;
		let totalCount = 0;

		// 加载素材库函数
		const loadMaterialsPage = async (page: number) => {
			try {
				materialGrid.empty();
				loadingEl.classList.add('content-visible');
				loadingEl.classList.remove('content-hidden');

				const materials = await this.plugin.wechatPublisher.getWechatMaterials(page, pageSize, this.accountId);

				if (materials.items.length === 0 && page === 0) {
					materialGrid.createEl('div', { text: '没有找到素材，请上传新图片' });
					return;
				}

				// 更新分页信息
				totalCount = materials.totalCount;
				currentPage = page;
				pageInfo.textContent = `第${page + 1}页 / 共${Math.ceil(totalCount / pageSize)}页`;

				// 更新分页按钮状态
				prevButton.disabled = page === 0;
				nextButton.disabled = (page + 1) * pageSize >= totalCount;

				// 加载素材项
				loadingEl.classList.add('content-hidden');
				loadingEl.classList.remove('content-visible');

				for (const material of materials.items) {
					const materialItem = materialGrid.createDiv({
						cls: 'material-item material-item-unselected'
					});

					// 添加图片
					const img = materialItem.createEl('img');
					img.src = material.url;

					// 添加素材名称
					materialItem.createEl('div', {
						text: material.name || '未命名素材',
						cls: 'material-item-name'
					});

					// 点击选择素材
					materialItem.addEventListener('click', () => {
						// 移除其他选中项的样式
						const items = materialGrid.querySelectorAll('.material-item');
						items.forEach((item: HTMLElement) => {
							item.classList.remove('material-item-selected');
							item.classList.add('material-item-unselected');
						});

						// 设置当前选中项的样式
						materialItem.classList.remove('material-item-unselected');
						materialItem.classList.add('material-item-selected');

						// 设置选中的media_id
						this.selectedMediaId = material.media_id;

						// 存储当前选中的素材信息
						sessionStorage.setItem('selected_material', JSON.stringify({
							media_id: material.media_id,
							url: material.url,
							name: material.name
						}));

						// 启用素材库确认按钮
						materialConfirmButton.disabled = false;
					});
				}
			} catch (error) {
				console.error('加载素材库失败:', error);
				loadingEl.textContent = '加载素材库失败，请检查网络连接';
			}
		};

		// 标签切换事件
		materialTab.addEventListener('click', () => {
			materialTab.classList.add('active');
			localTab.classList.remove('active');

			materialContent.classList.add('content-visible');
			materialContent.classList.remove('content-hidden');
			localContent.classList.add('content-hidden');
			localContent.classList.remove('content-visible');

			// 切换确认按钮
			materialConfirmButton.classList.remove('content-hidden');
			localConfirmButton.classList.add('content-hidden');

			// 重置确认按钮状态
			materialConfirmButton.disabled = true;
		});

		localTab.addEventListener('click', () => {
			localTab.classList.add('active');
			materialTab.classList.remove('active');

			materialContent.classList.add('content-hidden');
			materialContent.classList.remove('content-visible');
			localContent.classList.add('content-visible');
			localContent.classList.remove('content-hidden');

			// 切换确认按钮
			materialConfirmButton.classList.add('content-hidden');
			localConfirmButton.classList.remove('content-hidden');

			// 重置确认按钮状态
			localConfirmButton.disabled = true;
		});

		// 文件选择事件
		let selectedFileData: ArrayBuffer | null = null;
		fileInput.addEventListener('change', (e) => {
			const target = e.target as HTMLInputElement;
			if (target.files && target.files.length > 0) {
				const selectedFile = target.files[0];

				// 读取文件数据（用于上传）
				const dataReader = new FileReader();
				dataReader.onload = (e) => {
					if (e.target && e.target.result) {
						selectedFileData = e.target.result as ArrayBuffer;
					}
				};
				dataReader.readAsArrayBuffer(selectedFile);

				// 显示预览
				const previewReader = new FileReader();
				previewReader.onload = (e) => {
					if (e.target && e.target.result) {
						imagePreview.empty();
						const img = imagePreview.createEl('img', {
							cls: 'preview-image'
						});
						img.src = e.target.result as string;

						// 保存预览图URL
						sessionStorage.setItem('preview_image_url', e.target.result as string);
					}
				};
				previewReader.readAsDataURL(selectedFile);

				// 启用本地图片确认按钮
				localConfirmButton.disabled = false;

				// 保存选中的文件
				sessionStorage.setItem('selected_file', JSON.stringify({
					name: selectedFile.name,
					type: selectedFile.type,
					size: selectedFile.size
				}));
			} else {
				imagePreview.textContent = '预览区域';
				localConfirmButton.disabled = true;
				selectedFileData = null;
				sessionStorage.removeItem('preview_image_url');
				sessionStorage.removeItem('selected_file');
			}
		});

		// 素材库确认按钮事件
		materialConfirmButton.addEventListener('click', () => {
			const selectedMaterial = sessionStorage.getItem('selected_material');
			if (!selectedMaterial) {
				new Notice('请先选择图片');
				return;
			}
			const material = JSON.parse(selectedMaterial) as SelectedMaterial;
			this.onImageSelected(material.media_id);
			this.close();
		});

		// 本地图片确认按钮事件
		localConfirmButton.addEventListener('click', () => {
			void (async () => {
				const selectedFileInfo = sessionStorage.getItem('selected_file');
				const previewImageUrl = sessionStorage.getItem('preview_image_url');

				if (!selectedFileInfo || !previewImageUrl || !selectedFileData) {
					new Notice('请先选择图片');
					return;
				}

				const fileInfo = JSON.parse(selectedFileInfo) as SelectedFileInfo;

				// 立即上传图片到微信获取 media_id
				localConfirmButton.disabled = true;
				localConfirmButton.textContent = '正在上传...';

				try {
					const mediaId = await this.plugin.wechatPublisher.uploadImageToWechat(
						selectedFileData,
						fileInfo.name,
						this.accountId
					);

					if (!mediaId) {
						new Notice('上传封面图失败，请重试');
						localConfirmButton.disabled = false;
						localConfirmButton.textContent = '确认';
						return;
					}

					// 保存上传成功的图片信息
					sessionStorage.setItem('selected_material', JSON.stringify({
						media_id: mediaId,
						url: previewImageUrl,
						name: fileInfo.name,
						isLocal: false  // 已经上传到微信，不再是本地图片
					}));

					this.onImageSelected(mediaId);
					new Notice('封面图上传成功');
					this.close();
				} catch (error: unknown) {
					console.error('上传封面图失败:', error);
					new Notice('上传封面图失败：' + (error instanceof Error ? error.message : String(error)));
					localConfirmButton.disabled = false;
					localConfirmButton.textContent = '确认';
				}
			})();
		});

		// 分页按钮事件
		prevButton.addEventListener('click', () => {
			if (currentPage > 0) {
				void loadMaterialsPage(currentPage - 1);
			}
		});

		nextButton.addEventListener('click', () => {
			if ((currentPage + 1) * pageSize < totalCount) {
				void loadMaterialsPage(currentPage + 1);
			}
		});

		// 初始化加载第一页
		await loadMaterialsPage(0);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}

// 发布模态框
export class PublishModal extends Modal {
	plugin: MPPlugin;
	markdownView: MarkdownView;
	titleInput: HTMLInputElement;
	descriptionInput: HTMLInputElement;
	authorInput: HTMLInputElement;
	platformSelect: HTMLSelectElement;
	accountSelect: HTMLSelectElement;
	coverImagePreview: HTMLElement;
	selectedCoverMediaId: string = '';

	constructor(app: App, plugin: MPPlugin, markdownView: MarkdownView) {
		super(app);
		this.plugin = plugin;
		this.markdownView = markdownView;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();

		// 添加相同的处理
		const modalEl = (this.containerEl.querySelector('.modal') as HTMLElement);
		if (modalEl) {
			modalEl.classList.add('mod-publish');
		}

		contentEl.createEl('h2', { text: '发布到内容平台' });

		// 标题输入
		const titleSetting = new Setting(contentEl)
			.setName('标题')
			.setDesc('文章标题');

		this.titleInput = activeDocument.createElement('input');
		this.titleInput.type = 'text';
		this.titleInput.value = this.markdownView.file?.basename || '';
		this.titleInput.className = 'full-width-input';

		titleSetting.controlEl.appendChild(this.titleInput);

		// 描述输入
		const descSetting = new Setting(contentEl)
			.setName('描述')
			.setDesc('文章摘要，显示在公众号消息列表中');

		this.descriptionInput = activeDocument.createElement('input');
		this.descriptionInput.type = 'text';
		this.descriptionInput.className = 'full-width-input';
		this.descriptionInput.placeholder = `可选，${WECHAT_DIGEST_LIMIT} 字以内`;

		descSetting.controlEl.appendChild(this.descriptionInput);

		// 作者输入（可从历史作者中选择，也可直接输入新作者）
		const authorSetting = new Setting(contentEl)
			.setName('作者')
			.setDesc('显示在公众号文章标题下方，可选择历史作者或输入新作者');

		this.authorInput = activeDocument.createElement('input');
		this.authorInput.type = 'text';
		this.authorInput.className = 'full-width-input';
		this.authorInput.placeholder = '可选，16字以内';
		this.authorInput.maxLength = 16;
		this.authorInput.setAttribute('list', 'mp-author-datalist');

		const authorDataList = activeDocument.createElement('datalist');
		authorDataList.id = 'mp-author-datalist';

		authorSetting.controlEl.appendChild(this.authorInput);
		authorSetting.controlEl.appendChild(authorDataList);

		// 从 frontmatter 提取标题、描述和作者
		if (this.plugin.mpSettings.extractFromFrontmatter) {
			const file = this.markdownView.file;
			if (file) {
				const cache = this.app.metadataCache.getFileCache(file);
				const frontmatter = cache?.frontmatter;
				if (frontmatter) {
					const titleKey = this.plugin.mpSettings.frontmatterTitleKey;
					const descKey = this.plugin.mpSettings.frontmatterDescriptionKey;
					const authorKey = this.plugin.mpSettings.frontmatterAuthorKey;
					const titleValue: unknown = frontmatter[titleKey];
					if (typeof titleValue === 'string' && titleValue) {
						this.titleInput.value = titleValue;
					}
					const descValue: unknown = frontmatter[descKey];
					if (typeof descValue === 'string' && descValue) {
						this.descriptionInput.value = descValue;
					}
					const authorValue: unknown = frontmatter[authorKey];
					if (typeof authorValue === 'string' && authorValue) {
						this.authorInput.value = authorValue;
					}
				}
			}
		}

		// 默认填入上次发布使用的作者
		if (!this.authorInput.value && this.plugin.mpSettings.authorList.length > 0) {
			this.authorInput.value = this.plugin.mpSettings.authorList[this.plugin.mpSettings.authorList.length - 1];
		}

		// 填充作者候选列表：历史发布过的作者 + 当前属性中的作者
		const authorCandidates = [...this.plugin.mpSettings.authorList];
		const currentAuthor = this.authorInput.value;
		if (currentAuthor && !authorCandidates.includes(currentAuthor)) {
			authorCandidates.push(currentAuthor);
		}
		for (const name of authorCandidates) {
			const option = activeDocument.createElement('option');
			option.value = name;
			authorDataList.appendChild(option);
		}

		// 平台选择
		const platformSetting = new Setting(contentEl)
			.setName('平台')
			.setDesc('目前只支持微信公众号');

		this.platformSelect = activeDocument.createElement('select');
		this.platformSelect.className = 'enhanced-publisher-platform-selector';

		const wechatOption = activeDocument.createElement('option');
		wechatOption.value = 'wechat';
		wechatOption.text = '微信公众号';
		this.platformSelect.appendChild(wechatOption);

		platformSetting.controlEl.appendChild(this.platformSelect);

		// 公众号账号选择
		const accounts = this.plugin.settingsManager.getSettings().wechatAccounts;
		const activeAccountId = this.plugin.settingsManager.getSettings().activeWechatAccountId;

		const accountSetting = new Setting(contentEl)
			.setName('公众号')
			.setDesc('选择要发布到的公众号，内容将保存到草稿箱');

		this.accountSelect = activeDocument.createElement('select');
		this.accountSelect.className = 'enhanced-publisher-platform-selector';

		if (accounts.length === 0) {
			const emptyOption = activeDocument.createElement('option');
			emptyOption.value = '';
			emptyOption.text = '请先在设置中添加公众号';
			this.accountSelect.appendChild(emptyOption);
			this.accountSelect.disabled = true;
		} else {
			for (const account of accounts) {
				const option = activeDocument.createElement('option');
				option.value = account.id;
				option.text = account.name || `公众号 (${account.appId.slice(0, 6)}...)`;
				if (account.id === activeAccountId) {
					option.selected = true;
				}
				this.accountSelect.appendChild(option);
			}
		}

		accountSetting.controlEl.appendChild(this.accountSelect);

		// 封面图选择
		const coverSetting = contentEl.createDiv({ cls: 'cover-setting' });

		const coverLeft = coverSetting.createDiv({ cls: 'cover-setting-left' });
		coverLeft.createDiv({ cls: 'cover-setting-label', text: '封面图' });
		coverLeft.createDiv({ cls: 'cover-setting-desc', text: '可选，未选择时使用正文第一张图' });

		const selectCoverButton = coverLeft.createEl('button', {
			cls: 'mod-cta',
			text: '选择封面图'
		});

		const coverRight = coverSetting.createDiv({ cls: 'cover-setting-right' });
		this.coverImagePreview = coverRight.createDiv({ cls: 'cover-preview' });
		this.coverImagePreview.textContent = '未选择，将使用正文第一张图';
		selectCoverButton.addEventListener('click', () => {
			// 打开封面图选择模态框
			const selectedAccountId = this.accountSelect.value;
			const coverImageModal = new CoverImageModal(this.app, this.plugin, (mediaId) => {
				this.selectedCoverMediaId = mediaId;

				// 更新预览区域
				this.coverImagePreview.empty();
				const img = activeDocument.createElement('img');
				img.className = 'preview-image';

				// 从sessionStorage获取选中的素材信息
				const selectedMaterial = sessionStorage.getItem('selected_material');
				if (selectedMaterial) {
					const material = JSON.parse(selectedMaterial) as SelectedMaterial;
					if (material.url) {
						img.src = material.url;
						this.coverImagePreview.appendChild(img);
					} else {
						this.coverImagePreview.textContent = '已选择封面图';
					}
				} else {
					this.coverImagePreview.textContent = '已选择封面图';
				}
			}, selectedAccountId);
			coverImageModal.open();
		});

		// 创建发布按钮容器并居中
		const publishButtonContainer = contentEl.createDiv({
			cls: 'publish-button-container'
		});

		// 发布按钮
		const publishButton = publishButtonContainer.createEl('button', {
			text: '发布',
			cls: 'enhanced-publisher-publish-button'
		});

		publishButton.addEventListener('click', () => {
			void (async () => {
				const title = this.titleInput.value;
				const platform = this.platformSelect.value;

				if (!title) {
					new Notice('请输入标题');
					return;
				}

				const digest = this.descriptionInput.value;
				const digestError = getDigestError(digest);
				if (digestError) {
					new Notice(digestError);
					this.descriptionInput.focus();
					return;
				}

				if (!this.markdownView.file) {
					new Notice('无法获取当前文件');
					return;
				}

				// 使用 markdownToHtml 渲染内容（通过 juice 内联 CSS，确保样式在公众号后台正确显示）
				const content = this.markdownView.getViewData();

				publishButton.disabled = true;
				publishButton.textContent = '正在转换内容...';
				const progress = getProgressIndicator(this.app);
				progress.show(1, '正在转换内容...');

				let publishStarted = false;
				try {
					const htmlContent = await markdownToHtml(
						this.app,
						content,
						this.markdownView.file?.path || '',
						this.plugin.themeManager,
						this.plugin.mpSettings.convertMathToSVG,
						this.plugin.mpSettings.showImageCaption,
						this.plugin.mpSettings.convertLinksToFootnotes,
						'api',
					);

					if (platform === 'wechat') {
						// 获取选中的公众号账号
						const selectedAccountId = this.accountSelect.value;
						const selectedAccount = this.plugin.settingsManager.getWechatAccountById(selectedAccountId);

						if (!selectedAccount || !selectedAccount.appId || !selectedAccount.appSecret) {
							new Notice('请先在设置中配置公众号的 AppID 和 AppSecret');
							return;
						}

						// 已选择封面时，从 sessionStorage 获取最新的 media_id；
						// 未选择时保持为空，由发布流程回退到正文第一张图
						if (this.selectedCoverMediaId) {
							const selectedMaterial = sessionStorage.getItem('selected_material');
							if (selectedMaterial) {
								const material = JSON.parse(selectedMaterial) as SelectedMaterial;
								this.selectedCoverMediaId = material.media_id;
							}
						}

						publishStarted = true;
						publishButton.textContent = '正在发布...';
						const success = await this.plugin.publishToWechat(
							title,
							htmlContent,
							this.selectedCoverMediaId,
							this.markdownView.file,
							selectedAccountId,
							digest,
							this.authorInput.value
						);

						if (success) {
							this.close();
						}
					}
				} catch (error: unknown) {
					console.error('发布失败:', error);
					new Notice('发布失败：' + (error instanceof Error ? error.message : String(error)));
				} finally {
					if (!publishStarted) {
						progress.hide();
					}
					publishButton.disabled = false;
					publishButton.textContent = '发布';
				}
			})();
		});
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}
